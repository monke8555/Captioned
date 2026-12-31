# Captioned

A small desktop widget for Windows, Mac and Linux that shows pictures from Wikipedia with their real captions: the ones that turned out accidentally poetic, funny or sad.

> In a maze, one can get lost on a voluntary basis

It comes with 1,742 hand-checked captions. There is a new one every day, and you can move to the next whenever you like. None repeat until you have seen them all.

## Installing it

Download it from the [latest release](https://github.com/monke8555/Captioned/releases/latest).

- **Windows**: run the `.exe`. If SmartScreen appears, choose **More info**, then **Run anyway**.
- **Mac**: open the `.dmg` and drag Captioned to Applications. The first time you open it, macOS blocks it: go to **System Settings > Privacy & Security** and choose **Open Anyway**.
- **Linux**: install the `.deb`, or make the `.AppImage` executable and run it. On GNOME, the tray icon needs the AppIndicator extension.

The warnings appear because the app isn't signed with a paid certificate.

## Using it

| | |
|---|---|
| Next or previous caption | The arrows, or <kbd>→</kbd> and <kbd>←</kbd> |
| Save one for later | The bookmark, or <kbd>S</kbd> |
| See the ones you saved | **View saved** |
| Open the Wikipedia article | The blue link |
| Move it | Drag the picture |
| Resize it | Drag an edge |
| Hide it or bring it back | Click the tray icon (menu bar on Mac) |
| Start with the computer, or quit | Right-click the tray icon |

The widget sits on the desktop behind your other windows, and remembers its place, its size and which captions you have seen. On Windows and Mac it also stays put when you use Show Desktop. Many Linux desktops don't let an app stay behind other windows or choose its own place, so there it acts more like a normal small window. Pictures load from Wikipedia, so they need an internet connection.

## Running it from source

You need [Node.js](https://nodejs.org) 22 or newer and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```
npm install
npm run dev      # run it
npm test         # run the tests
npm run build    # make an installer, in src-tauri/target/release/bundle
```

The captions are in [`src/captions.csv`](src/captions.csv), one per row, with links to the article, the picture and the picture's source page.

## Credits

Captions are from [Wikipedia](https://en.wikipedia.org) and its contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each picture has its own author and licence, listed on the page in the `image_source_page` column. Captioned is not affiliated with Wikipedia or the Wikimedia Foundation.
