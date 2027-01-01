import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readField } from '../js/core/analyzer.js';
import { alliancesOf, findRobots, followRobots, inMidfield, isSure } from '../js/core/robots.js';
import { cameraAt, film, makeMatch } from './scene.js';

const [width, height] = [960, 720];
const around = (degrees) => { const a = (degrees * Math.PI) / 180; return { x: 3000 * Math.cos(a), y: 3000 * Math.sin(a), z: 1750 }; };
/** off: how far the place of the phone is from where the app thinks it is, in mm. On real fields that's a few cm. */
const look = (match, eye, off = 0) => {
  const from = (dx, dy) => cameraAt({ ...eye, x: eye.x + dx, y: eye.y + dy }, { x: dx, y: dy, z: 100 }, { width, height, lens: 0.65 });
  return readField(film(match, from(0, 0), width, height), from(off, off / 2)).robots;
};

test('walking around once shows where all four robots are, their alliances, and who is in the Midfield', () => {
  const ROBOTS = [[330, 330, 'red'], [-420, -150, 'blue'], [1100, 50, 'red'], [-150, -900, 'blue']], match = makeMatch(1, { robots: ROBOTS });
  let robots = [];
  for (let degrees = 0; degrees < 360; degrees += 20) robots = followRobots(robots, look(match, around(degrees)));
  const known = robots.filter(isSure), sides = alliancesOf(known);
  assert.equal(known.length, 4);
  for (const [x, y, side] of ROBOTS) {
    const i = known.findIndex((robot) => Math.hypot(robot.x - x, robot.y - y) < 200);
    assert.ok(i >= 0, `the robot at ${x}, ${y}`);
    assert.equal(sides[i], side);
    assert.equal(inMidfield(known[i]), inMidfield({ x, y }));
  }
});

test('a robot at the edge of the Midfield is in when part of it is over the line, also when it covers the tape', () => {
  const ROBOTS = [[250, 560, 'red', true], [-470, 330, 'blue', true], [700, -500, 'red', false], [-640, -420, 'blue', false]], match = makeMatch(1, { robots: ROBOTS });
  for (const off of [0, 40]) {
    let robots = [];
    for (let degrees = 262; degrees < 279; degrees += 2) robots = followRobots(robots, look(match, around(degrees), off));
    const known = robots.filter(isSure);
    assert.equal(known.length, 4, JSON.stringify(known));
    for (const [x, y, , inside] of ROBOTS) {
      const robot = known.find((one) => Math.hypot(one.x - x, one.y - y) < 150);
      assert.ok(robot, `the robot at ${x}, ${y}: ${JSON.stringify(known)}`);
      assert.equal(inMidfield(robot), inside, `the robot at ${x}, ${y}`);
    }
  }
});

test('robots that stand right next to each other are told apart', () => {
  // Four in a row, and two behind two others. Then how many red and blue ones have a part in the Midfield.
  for (const [ROBOTS, count] of [
    [[[-900, -300, 'red'], [-470, -280, 'blue'], [-40, -250, 'red'], [400, -220, 'blue']], [1, 2]],
    [[[-300, -450, 'red'], [-330, 0, 'blue'], [150, -400, 'blue'], [330, 120, 'red']], [2, 2]],
  ]) {
    const match = makeMatch(1, { robots: ROBOTS });
    let robots = [];
    for (let degrees = 261; degrees < 281; degrees += 2) robots = followRobots(robots, look(match, around(degrees)));
    const known = robots.filter(isSure), sides = alliancesOf(known), inside = known.map(inMidfield);
    assert.deepEqual(['red', 'blue'].map((side) => sides.filter((one, i) => one === side && inside[i]).length), count, JSON.stringify(known));
  }
});

// One look from the near side: robots that were found, [x, y, how sure], on a floor that is bare except where they stand and where it can't be seen.
const seen = (found, isHidden = () => false) => ({
  found: found.map(([x, y, sure]) => ({ x, y, sure, red: 3 })),
  eye: { x: 0, y: -3000, z: 1700 },
  at: (x, y) => {
    const near = found.find(([a, b]) => Math.hypot(a - x, b - y) < 250);
    return isHidden(x, y) ? null : near ? { x: near[0], y: near[1], sure: near[2], hidden: 0 } : { x, y, sure: -9, hidden: 0 };
  },
});
const follow = (robots, look, times) => { for (let i = 0; i < times; i++) robots = followRobots(robots, look); return robots; };
const places = (robots) => robots.filter(isSure).map(({ x, y }) => [Math.round(x), Math.round(y)]);

test('a parked robot stays where it is while something is in front of it', () => {
  const parked = follow([], seen([[300, 400, 4]]), 10), behind = (x, y) => Math.abs(x - 300) < 260 && y > 0;
  assert.deepEqual(places(parked), [[300, 400]]);
  assert.deepEqual(places(follow(parked, seen([], behind), 20)), [[300, 400]]);
  // A faint sign of something nearby isn't the robot.
  assert.deepEqual(places(follow(parked, seen([[-100, 300, 1]], behind), 2)), [[300, 400]]);
});

test('a robot that drives away is followed, and there is still only one', () => {
  let robots = follow([], seen([[300, 400, 4]]), 10);
  for (let x = 300; x >= -900; x -= 300) robots = followRobots(robots, seen([[x, 400, 4]]));
  assert.deepEqual(places(robots), [[-900, 400]]);
});

test('two robots are never in the same place, and there are never more than four', () => {
  const robot = { proof: 14, red: 5, looks: 12, still: 12 }, twice = [{ ...robot, x: 300, y: 400 }, { ...robot, x: 420, y: 480, proof: 11 }];
  assert.equal(followRobots(twice, seen([[300, 400, 4]])).length, 1);
  const five = [[-1200, -900], [-600, 900], [0, -500], [700, 800], [1200, -300]].map(([x, y]) => [x, y, 4]);
  assert.equal(places(follow([], seen(five), 10)).length, 4);
});

test('people and screens in front of the field are no robots', () => {
  const ROBOTS = [[250, 300, 'blue'], [-900, -300, 'red']], camera = cameraAt({ x: 0, y: -4600, z: 2600 }, { x: 0, y: 0, z: 100 }, { width, height, lens: 0.8 });
  const match = makeMatch(1, { robots: ROBOTS, people: [[-1450, -2080, 'blue'], [900, -2080, 'red']], screens: [[60, -1960]] });
  const found = places(follow([], readField(film(match, camera, width, height), camera).robots, 10));
  assert.equal(found.length, 2, JSON.stringify(found));
  for (const [x, y] of ROBOTS) assert.ok(found.some(([a, b]) => Math.hypot(a - x, b - y) < 250), `the robot at ${x}, ${y}`);
});

test('an empty field has no robots, only loose pins and tape', () => {
  for (const off of [0, 50]) {
    let robots = [];
    for (let degrees = 0; degrees < 360; degrees += 45) robots = followRobots(robots, look(makeMatch(4), around(degrees), off));
    assert.deepEqual(robots.filter(isSure), []);
  }
});

test('a robot from a match saved by an older version has only its middle', () => {
  assert.deepEqual([[0, 700], [0, 1000], [-400, 500]].map(([x, y]) => inMidfield({ x, y })), [true, false, true]);
  const [robot] = follow([{ x: 300, y: 1000, proof: 12, red: 3, looks: 9, still: 9 }], seen([[300, 1000, 4]]), 3);
  assert.ok(Number.isFinite(robot.gap) && !inMidfield(robot), JSON.stringify(robot));
});
