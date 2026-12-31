# Captioned

A small widget for Windows, Mac, Linux, Android and iPhone that shows pictures from Wikipedia with their real captions: the ones that turned out accidentally poetic, funny or sad.

> In a maze, one can get lost on a voluntary basis

It comes with 1,742 hand-checked captions. There is a new one every day, and you can move to the next whenever you like. None repeat until you have seen them all.

## Installing it

Download it from the [latest release](https://github.com/monke8555/Captioned/releases/latest).

- **Windows**: run the `.exe`. If SmartScreen appears, choose **More info**, then **Run anyway**.
- **Mac**: open the `.dmg` and drag Captioned to Applications. The first time you open it, macOS blocks it: go to **System Settings > Privacy & Security** and choose **Open Anyway**.
- **Linux**: install the `.deb`, or make the `.AppImage` executable and run it. On GNOME, the tray icon needs the AppIndicator extension.
- **Android** 8 or newer: open the `.apk` on your phone and allow your browser to install it. Then open Captioned and press **Add to home screen**.

The warnings appear because the app isn't signed with a paid certificate.

### iPhone

The iPhone version runs inside [Scriptable](https://apps.apple.com/app/scriptable/id1405459188), a free app. You need iOS 17 and Scriptable 1.8, or newer.

1. In Scriptable, add a new script, paste in everything from [`Captioned.js`](iphone/Captioned.js), and name it Captioned.
2. Add a medium or large Scriptable widget to your home screen.
3. Hold the widget, choose **Edit Widget**, and set **Script** to Captioned and **When Interacting** to **Run Script**.

Run the script inside Scriptable to see the captions you saved. The small widget has no room for buttons.

## Using it

On a computer:

| | |
|---|---|
| Next or previous caption | The arrows, or <kbd>→</kbd> and <kbd>←</kbd> |
| Make an earlier caption your latest one | Go back to it and press **Continue from here**, or <kbd>C</kbd> |
| Like or dislike one | The thumbs, or <kbd>L</kbd> and <kbd>D</kbd> |
| Save one for later | The bookmark, or <kbd>S</kbd> |
| See the ones you saved | **View saved** |
| Open the Wikipedia article | The blue link |
| Move it | Drag the picture |
| Resize it | Drag an edge |
| Hide it or bring it back | Click the tray icon (menu bar on Mac) |
| Start with the computer, turn off updates, or quit | Right-click the tray icon |

The widget sits on the desktop behind your other windows, and remembers its place, its size and which captions you have seen. On Windows and Mac it also stays put when you use Show Desktop. Many Linux desktops don't let an app stay behind other windows or choose its own place, so there it acts more like a normal small window. Pictures load from Wikipedia, so they need an internet connection.

## Updates

Captioned updates itself without asking:

- **Windows, Mac and the Linux AppImage**: always, unless you turn off **Update automatically** in the tray menu. The `.deb` can't, so install new versions yourself.
- **Android 12 or newer**: after you allow it once. The app asks the first time you open it. Older versions show a button when there is an update.
- **iPhone**: the script replaces itself. Change `AUTO_UPDATE` at the top to `false` to stop that.

## What it sends

Likes, dislikes and saves are counted, to find out which captions are good. Each one is sent with the caption's id and a random number made on your device, so that nobody is counted twice. There is no account, and no name, email or location is stored. The apps also check for changes to the captions a few times a day.

## Running it from source

You need [Node.js](https://nodejs.org) 22 or newer and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```
npm install
npm run dev      # run it
npm test         # run the tests
npm run build    # make an installer, in src-tauri/target/release/bundle
```

The Android app is in [`android`](android) and builds with `gradle -p android assembleDebug`. The iPhone script is in [`iphone`](iphone).

### The server

[`server`](server) is a Cloudflare Worker with a D1 database. It hands the captions to the apps, counts the reactions, and has a dashboard at its root for editing, adding and hiding captions. Changes reach the apps within hours, and nobody loses their place.

```
cd server
npm install
npx wrangler secret put ADMIN_PASSWORD   # set the dashboard password
npm run deploy
```

[`src/captions.csv`](src/captions.csv) is the list the apps start with, before they have reached the server.

## Credits

Captions are from [Wikipedia](https://en.wikipedia.org) and its contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each picture has its own author and licence, listed on the page in the `image_source_page` column. Captioned is not affiliated with Wikipedia or the Wikimedia Foundation.
