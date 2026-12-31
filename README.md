# StackScore

Scores a V5RC Override (2026-27) match live. Open it, press **Start** and point your phone at the field. The score appears on the camera picture and changes when the field does. There are no photos to take, no corners to mark and nothing to upload.

It runs in the browser, on the phone itself. Camera pictures never leave it, and the page isn't allowed to send anything to another site.

## Use it

1. Press **Start** and allow the camera. That is the only permission it needs.
2. Stand anywhere around the field with at least three goals in the picture. Hold the phone upright, so the tops of the stacks are in view.
3. Move around until all nine goals and four toggles have been seen. What it counted is drawn next to each real stack, so you can compare them level by level.
4. When something changes, point the phone at it again. The score follows.
5. Press **Finish** for the score sheet. Check what it asks about, and enter the robots in the Midfield.

To try it without a field, play a match video on a computer and point your phone at the screen.

- **It keeps its own copy of the field.** The copy starts at 0 to 0 and the score always comes from it. Whatever is out of view, blocked or unclear keeps its last value.
- **Nothing is added up.** Seeing a goal or toggle again replaces its value, so new pins, removed pins and flipped toggles are all picked up.
- **A change needs several looks that agree:** 4 for something new and 8 for something that is gone, at up to 4 looks a second. When a whole stack seems to be gone, the app keeps it and asks, because it's usually a robot in the way.
- **Your corrections win.** Tap a part of the small field to fix a goal or toggle. It stays that way until you tap **Look again**.
- **When it can't tell where it is,** it says so and changes nothing.

Turn on **Practice or skills run** if black goals can be empty. In a match they always hold a pin, so the app ignores a look that says otherwise.

### What it can't do

- See past robots, or count a stack whose top is outside the picture.
- Work from a close-up of one goal. It needs about three to know where it is.
- Tell an empty red or blue goal from one that holds a single pin of its color when it looks down on it steeply. It then asks you to look from farther away.
- See whether a toggle is fully seated and clear of robots (SC4). It asks about every red and blue one after Finish.
- Know who won autonomous or which robots are in the Midfield. You enter those.

## How it works

| Step | File |
|---|---|
| Up to 4 times a second, take a picture and hand it to a worker, so the screen never freezes | `js/live.js`, `js/live-worker.js` |
| Work out where the phone is from the colors and spacing of the goals, with no AI model and no motion sensor | `js/core/finder.js` |
| Read the strip of pixels above each goal, and match it against stacks that can really be built | `js/core/analyzer.js`, `js/core/decoder.js` |
| Update the app's copy of the field when enough looks agree | `js/core/match.js` |
| Score that copy with the rules in the Game Manual | `js/core/scoring.js` |

There is nothing to build and nothing to install. It's plain JavaScript, and [Preact](https://preactjs.com) draws the screens.

## How well it reads

**It hasn't been tried on a real field with a real phone yet.** So far there are three kinds of tests. A goal counts as right when its red, blue and yellow counts are all right.

| Test | Goals | Toggles |
|---|---|---|
| 6 simulated walks along the field wall, with robots driving and pins and toggles changing halfway | Upright: 52 of 54 right, 2 wrong. Sideways: 42 right, 4 wrong, 8 not seen | 48 of 48 right |
| 12 frames from public match videos, turning a simulated phone across each one for 20 seconds | Upright: 91 of 101 right, 4 wrong, 6 not seen. Sideways: 88 right, 4 wrong, 9 not seen | 57 of 60 right, 3 not seen, in the 10 frames where they could be compared |
| The same 12 frames, shown on a simulated computer screen for 3 seconds | Sideways: 84 of 101 right, 2 wrong, 15 not seen. Upright: 81 right, 5 wrong, 15 not seen | not compared |

"Not seen" is the safe kind of miss: the app says so and asks for another look. Held upright, the phone knew where it was in 83% of the looks on the walks and in 97% on the video frames.

The simulated walks are computer drawings with estimated sizes, and real gyms are harder. The right answers for the video frames were read by eye from small pictures, so a few could be off. Compare each goal with the field before trusting a close score.

On the picture the tests use, every goal and toggle is read exactly as the StackScore iPhone app reads it.

## Publish it with GitHub Pages

1. Put everything in this folder at the top level of a public GitHub repository, so `index.html` isn't inside another folder.
2. In the repository, open **Settings**, then **Pages**.
3. Under **Build and deployment**, set Source to **Deploy from a branch**, choose **main** and **/ (root)**, and press Save.
4. After a minute or two the site is at `https://YOUR-NAME.github.io/REPOSITORY-NAME/`.

The site keeps a copy of itself on each phone, so it opens without a connection. After a change, visitors get the new version within a few seconds of opening it or coming back to it, but never while someone is scoring.

## Good to know

- To put it on a phone's Home Screen, use Share, then **Add to Home Screen** on iPhone, or the browser menu on Android.
- The current match is saved in the browser until you start a new one. Safari may delete it if you don't open the site for a week.
- It needs Safari 16.4, Chrome or Edge 111, Firefox 114, or newer.

## Change it

| To change | Edit |
|---|---|
| Points, after a manual update | `POINTS` in `js/core/scoring.js` |
| How colors are told apart | `tint` in `js/core/colors.js` |
| How many looks a change needs | `LOOKS` in `js/core/match.js`. Fewer looks means more mistakes |
| Screens and wording | `js/views` |
| Colors and layout | `style.css` |

If you add a file, also add it to the list at the top of `sw.js`, or the site won't work offline. The tests check this.

To try it on a computer with a webcam, run this in the folder and open http://localhost:8000. Opening `index.html` directly doesn't work, and phones only share the camera with `https` sites.

```
python3 -m http.server
```

With Node.js 22 or newer, `npm test` checks the rules, the reading, the live camera's logic, the saved match, and that visitors get new versions.

## Credits

Uses [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm). Their licenses are in `js/vendor`.

StackScore is not made or endorsed by VEX Robotics or the RECF. Scoring follows Game Manual v2.2. The Head Referee decides the official score.
