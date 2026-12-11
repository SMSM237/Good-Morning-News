import { expect, test } from "vitest";
import { swipeDestination, swipeOffset } from "./swipe";
test("swipe follows a finger, bounds one page and resists outer edges", () => {
  expect(swipeOffset(60,360,1)).toBe(60);
  expect(swipeOffset(-900,360,1)).toBe(-360);
  expect(swipeOffset(200,360,0)).toBeGreaterThan(0);
  expect(swipeOffset(200,360,0)).toBeLessThan(30);
  expect(swipeOffset(-200,360,2)).toBe(-swipeOffset(200,360,0));
});
test("short drags return, distance and intentional flicks commit, edges never wrap", () => {
  expect(swipeDestination(1,100,360,600)).toBe(0);
  expect(swipeDestination(1,-40,360,60)).toBe(2);
  expect(swipeDestination(1,40,360,600)).toBe(1);
  expect(swipeDestination(1,15,360,10)).toBe(1);
  expect(swipeDestination(0,100,360,100)).toBe(0);
  expect(swipeDestination(2,-100,360,100)).toBe(2);
});
