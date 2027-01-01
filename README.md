# StackScore

Scores a V5RC Override (2026-27) match live. Open it, press **Start** and point your phone at the field. The score appears on the camera picture and changes when the field does. There are no photos to take, no corners to mark and nothing to upload.

It runs in the browser, on the phone itself. Camera pictures never leave it, and the page isn't allowed to send anything to another site.

## Use it

1. Press **Start** and allow the camera. That is the only permission it needs.
2. Stand on any side of the field, with at least three goals in the picture. Hold the phone any way you like, but keep the tops of the stacks in view.
3. Move around until all nine goals and four toggles have been seen. What it counted is drawn next to each real stack, so you can compare them level by level. The see-through half of an empty cup on top is drawn too, but it's worth nothing.
4. When something changes, point the phone at it again. The score follows.
5. When time is up, show it the Midfield. It counts the robots parked there, or you tap **0**, **1** or **2** for each alliance yourself. The center goal's yellow pins follow right away.
6. Press **Finish** before anyone picks up a robot, and check what the score sheet asks about.

To try it without a field, play a match video on a computer and point your phone at the screen. Hold it sideways and straight in front of the screen, so the field fills the picture. The bigger the stacks are, the better it reads them.

- **It keeps its own copy of the field.** The copy starts at 0 to 0 and the score always comes from it. Whatever is out of view, blocked or unclear keeps its last value.
- **Nothing is added up.** Seeing a goal or toggle again replaces its value, so new pins, removed pins and flipped toggles are all picked up.
- **A change needs several looks that agree:** 4 for something new, 6 for robots in the Midfield and 8 for something that is gone, at up to 4 looks a second. When a whole stack seems to be gone, the app keeps it and asks, because it's usually a robot in the way.
- **Pins behind a robot stay as they were.** When one parks in front of a goal and hides the lowest pins, the app keeps those and follows the rest. Pins only go on and come off at the top.
- **Toggles count for the color that faces into the field.** They are triangles, so someone outside the wall sees another color. The app knows where the phone is and how the colors follow each other, and always gives the one that counts.
- **It follows up to four robots,** two for each alliance, and draws them on the small field. Each one in the Midfield is worth 8 points, and the alliance with more of them there gets the center goal's yellow pins (SC5, SC6).
- **Your corrections win.** Tap a part of the small field to fix a goal or toggle. It stays that way until you tap **Look again**. A number of robots you tapped stays until you tap it again.
- **When it can't tell where it is,** it says so and changes nothing.

Turn on **Practice or skills run** if black goals may start without their yellow pin. In a match each one starts with it and keeps it (SG10), so the app ignores a look that says otherwise.

### What it can't do

- See past robots, or count a stack whose top is outside the picture.
- Always make out an empty cup on a far goal, because the background shows through it. That goal can stay a question mark until you get closer.
- Work from a close-up of one goal. It needs about three to know where it is.
- Read stacks from right above them. The top pin hides the rest, so it asks you to look from farther away.
- Tell an empty red or blue goal from one that holds a single pin of its color when it looks down on it steeply. It then asks you to look from farther away.
- See whether a toggle is fully seated and clear of robots (SC4). It asks about every red and blue one after Finish.
- Always count the robots right. One can hide another, and an arm that reaches over the line counts too (SC6), but the app goes by where a robot stands. It asks you to confirm the Midfield after Finish.
- Know who won autonomous. You enter that.

## How it works

| Step | File |
|---|---|
| Up to 4 times a second, take a picture and hand it to a worker, so the screen never freezes | `js/live.js`, `js/live-worker.js` |
| Work out where the phone is from the colors and spacing of the goals, with no AI model and no motion sensor | `js/core/finder.js` |
| Get that place exact, and check that it's the right one, from the goals and the white tape on the floor | `js/core/place.js` |
| Take the pale colors of a filmed screen or a very bright room back to normal | `js/core/colors.js` |
| Follow each stack up from its goal, half a pin at a time, and match it against stacks that can really be built | `js/core/analyzer.js`, `js/core/stack.js`, `js/core/decoder.js` |
| Tell the halves of pins and cups apart by their color and what's around them, with a small neural network (1,925 numbers) that was trained on match pictures | `js/core/strip.js`, `js/core/halves.js` |
| Leave out what only stands behind a stack, such as another goal or the cups along the walls | `js/core/behind.js` |
| Read the toggles. From the sides it can see, it works out which color faces into the field | `js/core/toggles.js` |
| Find the robots with another small network (13,507 numbers), trained on pictures of matches, so it can tell them from people, piles of pins and each other | `js/core/spots.js`, `js/core/robotnet.js` |
| Follow them, see who stands in the Midfield, and read their alliance from their license plates | `js/core/robots.js` |
| Update the app's copy of the field when enough looks agree | `js/core/match.js` |
| Score that copy with the rules in the Game Manual | `js/core/scoring.js` |

There is nothing to build and nothing to install. It's plain JavaScript, and [Preact](https://preactjs.com) draws the screens.

## How well it reads

**It hasn't been tried on a real field yet.** So far it has been tested with one iPhone in front of a match video, on still pictures from match videos, and on drawn matches where the right answer is known.

| Test | Goals | Toggles |
|---|---|---|
| 13 pictures from 6 YouTube videos it had never seen | 87 of 98 right, 1 wrong, 10 left out | 40 of 44 right, 4 left out |
| The same pictures filmed from a screen by a simulated phone, once upright and once sideways | 111 of 129 right, 3 wrong, 15 left out | 47 of 56 right, 9 left out |
| 124 pictures from 79 videos that were used to build it | 782 of 919 right, 14 wrong, 123 left out | 261 of 276 right, 15 left out |
| The same pictures filmed from a screen, once upright and once sideways | 1,243 of 1,544 right, 19 wrong, 282 left out | 375 of 473 right, 3 wrong, 95 left out |
| A simulated phone turning across 12 of those for 15 seconds, once upright and once sideways | 194 of 202 right, 8 left out | 95 of 96 right, 1 left out |
| 12 simulated walks around a drawn field, with robots driving, and pins and toggles changing halfway | 104 of 108 right, 4 wrong | 48 of 48 right |
| 192 drawn views from all around the field, at the height of a person | 1,679 of 1,728 right, 10 wrong, 39 left out | 740 of 768 right, 28 left out |

A goal counts as right when its red, blue and yellow counts are all right. Left out is the safe kind of miss: the app says it can't read it yet and asks for another look.

- **The first two rows are the ones to go by.** Those videos were kept aside, and nothing was trained on them. One more picture from them isn't counted, because it led to a fix. Each of the 124 others was read without what the app had learned from its own video. Their toggles are only counted on 78 of them.
- **Tall stacks are harder.** The pictures show 192 stacks of three pins or more. It read 177 of them right and 4 wrong, and left 11 out. On the simulated screen it read 275 of 307 right and 12 wrong. Something right behind a stack can still fool it, and so can a screen seen at a slant.
- **A screen is harder than a field.** It found the field in 16 of 26 filmed pictures in the second row and in 202 of 248 in the fourth, and only those are counted. Hold the phone sideways and straight in front of the screen.
- **Any side, any way to hold it.** It found the field in 159 YouTube pictures, always in the right place. It missed 13 others that show most of one, often because people, a countdown or an ad covered a part of it. Most of those cameras stood at the two sides without drivers, the others behind the drivers, at the corners and above the field, from half a meter to 4.6 meters high. Turned to other angles, some upside down, all 43 pictures it was tried on were still found after 36 looks at most, about 9 seconds.
- **Any light, within reason.** Bright rooms and dim fields work. Strongly colored light doesn't always.
- **It isn't fooled easily.** 72 close-ups of robots and 50 pictures without an Override field never made it read anything.
- **Robots are harder too.** In 97 pictures it's clear how many stand in the Midfield. The app's number was right in 96 of them, and in 264 of 270 when they were filmed from a screen. Where at least one stood there, it was 20 of 21 and 58 of 60. Each picture was read without what the app had learned from its own event. Who they belong to is harder to see: where that's clear for every robot, the number for each alliance was right in 7 of 9 pictures and in 21 of 27 filmed ones. In the walks, the number was right at the end of 10 of 12. Robots that hide each other, stand right next to each other or only just reach over the line can still fool it. That's why it asks, and why you can tap the numbers yourself.

The right answers for the pictures were read by eye, so a few could be off. Compare each goal with the field before trusting a close score.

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
| How colors are told apart | `tint` in `js/core/colors.js`. The numbers in `js/core/halves.js` can't be changed by hand |
| How many looks a change needs | `LOOKS` in `js/core/match.js`. Fewer looks means more mistakes |
| Screens and wording | `js/views` |
| Colors and layout | `style.css` |

If you add a file, also add it to the list at the top of `sw.js`, or the site won't work offline. The tests check this.

To try it on a computer with a webcam, run this in the folder and open http://localhost:8000. Opening `index.html` directly doesn't work, and phones only share the camera with `https` sites.

```
python3 -m http.server
```

With Node.js 22 or newer, `npm test` checks the rules, the reading, the live camera's logic, the saved match, and that visitors get new versions. It draws its own matches (`test/scene.js`) and films them from every side, and also from a screen.

## Credits

Uses [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm). Their licenses are in `js/vendor`.

StackScore is not made or endorsed by VEX Robotics or the RECF. Scoring follows Game Manual v2.2. The Head Referee decides the official score.
