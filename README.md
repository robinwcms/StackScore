# StackScore for the web

Scores a V5RC Override (2026-27) match, live through a phone's camera or from photos of the finished field. It runs in the browser. Photos and scoring by hand also work on a computer.

Everything happens on your device. Camera pictures and photos are never uploaded, and the page isn't allowed to send anything to another site.

## Publish it with GitHub Pages

There is nothing to build. The files in this folder are the site.

1. Put everything in this folder at the top level of a public GitHub repository, so `index.html` isn't inside another folder.
2. In the repository, open **Settings**, then **Pages**.
3. Under **Build and deployment**, set Source to **Deploy from a branch**, choose **main** and **/ (root)**, and press Save.
4. After a minute or two the site is at `https://YOUR-NAME.github.io/REPOSITORY-NAME/`.

After a change, visitors get the new version within a few seconds of opening the site or coming back to it. It first shows the copy saved on their device, which is what lets it work without a connection. Then it loads the new version by itself, but never while someone is scoring or taking a photo.

## Score live

This takes no photos. The camera stays on, and the score changes with what it sees.

1. On a phone, press **Score live**, then **Start**, and allow the camera and the motion sensor. The sensor tells the app which way is up.
2. Point the phone at the field with at least three goals in view, held upright or sideways. There are no corners to mark.
3. Walk around until all nine goals and four toggles have been seen.
4. Press **Finish** to open the score sheet. Check what it asks about, and enter the autonomous bonus and the robots in the Midfield.

The app keeps its own copy of the field, and the score always comes from that copy.

- **It starts at 0 to 0, with everything marked as not seen yet.** Whatever is out of view, blocked or unclear keeps its last value.
- **Nothing is added up.** Seeing a goal or toggle again replaces its value, so added pins, removed pins and turned toggles are all picked up.
- **A change needs several looks that agree.** At 2 looks a second, a new pin takes about 2 seconds to show, and a removed one about 4. When a whole stack seems to be gone, the app keeps it and asks, because it's usually a robot in the way.
- **Your corrections win.** Tap a part of the field to fix a goal or toggle. It stays that way until you tap **Look again**.
- **When the app can't tell where it's looking,** it says so and changes nothing.

Turn on **Practice or skills run** if black goals can be empty. In a match they always hold a pin, so the app ignores a look that says otherwise.

### What it can't do

- See past robots, or count a stack whose top is outside the picture.
- Work from a close-up of one goal. It needs about three in view to know where it is.
- Tell an empty red or blue goal from one that holds a single pin of its color when it looks down on it steeply. It then asks you to look from farther away.
- See whether a toggle is fully seated and clear of robots (SC4). It asks about every red and blue one after Finish.
- Work with an ultra-wide or clip-on lens, or on a device without a motion sensor.

## Score from photos

- **Take or choose a photo** with all four corners of the field wall in it, then drag the four handles to the outside top corners.
- **Check what it asks about.** Tabs with a yellow dot have something that was hard to read. Red and blue toggles always need a yes, for the same reason as above.
- **Enter the rest yourself:** the autonomous bonus and the robots in the Midfield.
- **Or count by hand** with − and +, with no photo at all.

## Good to know

To put it on a phone's Home Screen, use Share, then **Add to Home Screen** on iPhone, or the browser menu on Android. Open it once with a connection and it works offline after that.

The current match is saved in the browser until you start a new one. Safari may delete it if you don't open the site for a week.

It needs Safari 16.4, Chrome or Edge 111, Firefox 114, or newer.

## How well it reads

A goal counts as right when its red, blue and yellow counts are all right. Compare each goal with the field before trusting a close score.

### Live

**It hasn't been tried on a real field with a real phone yet.** So far there are two kinds of tests:

| Test | Goals | Toggles |
|---|---|---|
| 12 simulated walks around the field, with robots driving and pins and toggles changing | 103 of 108 right, 5 wrong | 46 of 48 right, 2 not seen |
| 12 frames from public match videos, turning a simulated phone across each one for 20 seconds | held sideways: 88 of 101 right, 8 wrong, 5 not seen. Upright: 90 right, 7 wrong, 4 not seen | not compared |

Most mistakes on the real frames were a stack read as empty, or something behind a goal counted as part of its stack.

### Photos

| Test | Goals right | Wrong with no warning |
|---|---|---|
| 200 simulated matches, one photo each | 95% of those with a clear view | 11 of 1,800 |
| The same, with a second photo from the opposite side | 99% of those with a clear view | 5 of 1,800 |
| The same 12 real frames | 86 of 101 | 1 of 101 |

On the real frames, ordinary lenses did better (33 of 35) than wide, curved ones (53 of 66). The right answers were read by eye from small pictures, so a few could be off. The simulated matches are computer drawings with estimated sizes, and real gyms are harder.

The reader is the same as in the StackScore iPhone app, which works from photos only. On 177 pictures, both gave identical answers for every goal and toggle.

## Change it

| To change | Edit |
|---|---|
| Points, after a manual update | `POINTS` in `js/core/scoring.js` |
| How colors are told apart | `tint` in `js/core/colors.js` |
| How many looks a change needs | `LOOKS` in `js/core/livemap.js`. Fewer looks means more mistakes, so try it on real video first |
| Screens and wording | `js/views` |
| Colors and layout | `style.css` |

If you add a file, also add it to the list at the top of `sw.js`, or the site won't work offline. The tests check this.

To try it on a computer, run this in the folder and open http://localhost:8000. Opening `index.html` directly doesn't work.

```
python3 -m http.server
```

Live scoring needs a phone, and phones only share the camera with `https` sites, so try that on the published site.

With Node.js 22 or newer, `npm test` checks the rules, the score sheet, the photo reading, live scoring, and that visitors get new versions. There is nothing to install.

## Credits

Uses [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm). Their licenses are in `js/vendor`.

StackScore is not made or endorsed by VEX Robotics or the RECF. Scoring follows Game Manual v2.2. The Head Referee decides the official score.
