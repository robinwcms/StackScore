# StackScore for the web

Scores a V5RC Override (2026-27) match from a photo of the finished field. It runs in the browser on a phone or computer, and does the same as the StackScore iPhone app.

Photos are read on your device and never uploaded. The page isn't allowed to send anything to another site.

## Publish it with GitHub Pages

There is nothing to build. The files in this folder are the site.

1. Put everything in this folder at the top level of a public GitHub repository, so `index.html` isn't inside another folder.
2. In the repository, open **Settings**, then **Pages**.
3. Under **Build and deployment**, set Source to **Deploy from a branch**, choose **main** and **/ (root)**, and press Save.
4. After a minute or two the site is at `https://YOUR-NAME.github.io/REPOSITORY-NAME/`.

After a change, visitors get the new version the second time they open the site. The first visit still shows the copy saved on their device, which is what lets it work without a connection.

## Use it

- **Take or choose a photo**, then drag the four handles to the outside top corners of the field wall.
- **Check what it asks about.** Tabs with a yellow dot have something that was hard to read. Red and blue toggles always need a yes, because a photo doesn't show whether one is fully seated and clear of robots (SC4).
- **Enter the rest yourself:** the autonomous bonus and the robots in the Midfield.
- **Or count by hand** with − and +, with no photo at all.

To put it on a phone's Home Screen, use Share, then **Add to Home Screen** on iPhone, or the browser menu on Android. Open it once with a connection and it works offline after that.

The current match is saved in the browser until you start a new one. Safari may delete it if you don't open the site for a week.

It needs Safari 16.4, Chrome or Edge 111, Firefox 114, or newer.

## How well it reads

It uses the same method as the iPhone app. On 45 simulated photos, both gave identical answers for every goal and toggle.

In 200 simulated matches with one photo each, the app read 95% of the goals with a clear view correctly, and got 10 goals wrong without a warning. These are computer drawings with estimated sizes, so expect real gyms to be harder. Accuracy on real photos hasn't been measured. Compare each goal with its photo before trusting a close score.

## Change it

| To change | Edit |
|---|---|
| Points, after a manual update | `POINTS` in `js/core/scoring.js` |
| How colors are told apart | `tint` in `js/core/colors.js` |
| Screens and wording | `js/views` |
| Colors and layout | `style.css` |

If you add a file, also add it to the list at the top of `sw.js`, or the site won't work offline. The tests check this.

To try it on a computer, run this in the folder and open http://localhost:8000. Opening `index.html` directly doesn't work.

```
python3 -m http.server
```

With Node.js 22 or newer, `npm test` checks the rules, the score sheet and the photo reading. There is nothing to install.

## Credits

Uses [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm). Their licenses are in `js/vendor`.

StackScore is not made or endorsed by VEX Robotics or the RECF. Scoring follows Game Manual v2.2. The Head Referee decides the official score.
