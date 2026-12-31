#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_store::StoreExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

/// What the widget remembers about its window.
const REMEMBERED: StateFlags = StateFlags::POSITION.union(StateFlags::SIZE);

/// Set when the widget has moved or changed size since that was last written to disk.
static MOVED: AtomicBool = AtomicBool::new(false);

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show(app);
        }
    }
}

/// Windows' own desktop window, or null while Explorer is restarting.
#[cfg(windows)]
fn desktop() -> windows_sys::Win32::Foundation::HWND {
    use windows_sys::{w, Win32::UI::WindowsAndMessaging::FindWindowW};
    unsafe { FindWindowW(w!("Progman"), std::ptr::null()) }
}

/// Puts the widget directly above the desktop, behind every other window.
#[cfg(windows)]
fn send_behind(widget: isize) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindow, SetWindowPos, GW_HWNDPREV, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    unsafe {
        let above = GetWindow(desktop(), GW_HWNDPREV);
        if above as isize != widget {
            SetWindowPos(widget as _, above, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
        }
    }
}

/// Makes the desktop own the widget, so "Show desktop" and "Minimise all" leave it in place.
/// Explorer makes a new desktop window when it restarts, so this keeps checking for one.
#[cfg(windows)]
fn stay_on_desktop(app: &AppHandle) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowLongPtrW, GWLP_HWNDPARENT};
    if let Some(Ok(hwnd)) = app.get_webview_window("main").map(|w| w.hwnd()) {
        let widget = hwnd.0 as isize;
        let attach = move |owner: isize| unsafe { SetWindowLongPtrW(widget as _, GWLP_HWNDPARENT, owner) };
        let mut owner = desktop() as isize;
        attach(owner);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_secs(5));
            let now = desktop() as isize;
            if now != 0 && now != owner {
                owner = now;
                attach(owner);
            }
        });
    }
}

/// Makes macOS treat the widget as part of the desktop: "Show Desktop" and Mission Control leave
/// it in place, it is on every space, and "Hide Others" doesn't hide it.
#[cfg(target_os = "macos")]
fn stay_on_desktop(app: &AppHandle) {
    use objc2_app_kit::{NSNormalWindowLevel, NSWindow, NSWindowCollectionBehavior as Behavior};
    if let Some(Ok(pointer)) = app.get_webview_window("main").map(|w| w.ns_window()) {
        // Setup runs on the main thread, and the widget's window lives as long as the app.
        let window = unsafe { &*pointer.cast::<NSWindow>() };
        window.setCollectionBehavior(Behavior::CanJoinAllSpaces | Behavior::Stationary | Behavior::IgnoresCycle);
        window.setCanHide(false);
        // Behind normal windows. The setting in tauri.conf.json is lost when the window is created.
        window.setLevel(NSNormalWindowLevel - 1);
    }
}

const SETTINGS: &str = "settings.json";
const AUTO_UPDATE: &str = "autoUpdate";

fn auto_update(app: &AppHandle) -> bool {
    app.store(SETTINGS).ok().and_then(|s| s.get(AUTO_UPDATE)?.as_bool()).unwrap_or(true)
}

fn set_auto_update(app: &AppHandle, on: bool) {
    if let Ok(settings) = app.store(SETTINGS) {
        settings.set(AUTO_UPDATE, on);
        let _ = settings.save();
    }
}

/// Installs a newer version without asking, and starts it. Only updates signed with our key are accepted.
async fn update(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    // A .deb needs an administrator's password, so on Linux only the AppImage updates itself.
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return Ok(());
    }
    // Starting again would bring back a widget that was hidden on purpose.
    let hidden = app.get_webview_window("main").is_some_and(|w| !w.is_visible().unwrap_or(true));
    if hidden || !auto_update(app) {
        return Ok(());
    }
    if let Some(update) = app.updater()?.check().await? {
        update.download_and_install(|_, _| {}, || {}).await?;
        app.restart(); // on Windows the installer has already done this
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Opening the app again brings back a hidden widget.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(REMEMBERED)
                .build(),
        )
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let toggle_item = MenuItem::with_id(app, "toggle", "Show or hide", true, None::<&str>)?;
            let starts = app.autolaunch().is_enabled().unwrap_or(false);
            let startup = CheckMenuItem::with_id(app, "startup", "Start with computer", true, starts, None::<&str>)?;
            let updates = auto_update(app.handle());
            let updates = CheckMenuItem::with_id(app, "updates", "Update automatically", true, updates, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Captioned", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_item, &startup, &updates, &quit])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().expect("icon is bundled").clone())
                .tooltip("Captioned")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "toggle" => toggle(app),
                    "startup" => {
                        let auto = app.autolaunch();
                        let _ = if auto.is_enabled().unwrap_or(false) { auto.disable() } else { auto.enable() };
                        let _ = startup.set_checked(auto.is_enabled().unwrap_or(false));
                    }
                    "updates" => {
                        set_auto_update(app, !auto_update(app));
                        let _ = updates.set_checked(auto_update(app));
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        toggle(tray.app_handle());
                    }
                })
                .build(app)?;

            #[cfg(any(windows, target_os = "macos"))]
            stay_on_desktop(app.handle());
            show(app.handle());

            let handle = app.handle().clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(10));
                // Offline or not writable: try again later.
                let _ = tauri::async_runtime::block_on(update(&handle));
                thread::sleep(Duration::from_secs(6 * 60 * 60));
            });

            // Written soon after each change, so a shutdown or crash doesn't lose it.
            let handle = app.handle().clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(1));
                if MOVED.swap(false, Ordering::Relaxed) {
                    let _ = handle.save_window_state(REMEMBERED);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Alt+F4 or Cmd+W hides the widget. Quit is in the tray menu.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => MOVED.store(true, Ordering::Relaxed),
            // Windows raises a window when it is clicked.
            #[cfg(windows)]
            WindowEvent::Focused(true) => {
                if let Ok(hwnd) = window.hwnd() {
                    send_behind(hwnd.0 as isize);
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("Captioned failed to start")
        .run(|_app, _event| {
            // Closing only hides the widget, so an exit without a code means Windows destroyed it
            // along with the desktop, while Explorer was restarting. Start again.
            #[cfg(windows)]
            if let tauri::RunEvent::ExitRequested { code: None, .. } = _event {
                for _ in 0..60 {
                    if !desktop().is_null() {
                        break;
                    }
                    thread::sleep(Duration::from_millis(500));
                }
                _app.restart();
            }
        });
}
