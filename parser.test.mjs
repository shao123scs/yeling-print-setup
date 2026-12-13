import assert from "node:assert/strict";
import { parseRules, isReady } from "./dist/parser.mjs";

const files = ["讲义.pdf", "封面.pdf", "练习.pdf"].map((name, index) => ({ id: String(index), name }));

const ordinary = parseRules("普通（有彩印系列）双面打印，帮我打印一下，我中午十二点去拿", files);
assert.deepEqual(ordinary.items.map(({ color, sides }) => [color, sides]), [
  ["bw", "double"], ["bw", "double"], ["bw", "double"],
]);
assert.equal(isReady(ordinary), true);
assert(ordinary.issues.some(issue => issue.type === "pickup"));

const mixed = parseRules("帮我打印一下，第一个文件帮我彩色单面打印，别的帮我黑白双面打印", files);
assert.deepEqual(mixed.items.map(({ color, sides }) => [color, sides]), [
  ["color", "single"], ["bw", "double"], ["bw", "double"],
]);
assert.equal(isReady(mixed), true);

const missing = parseRules("帮我打印一下", files);
assert.equal(isReady(missing), false);
assert(missing.items.every(item => item.sides === null));

const outOfRange = parseRules("第四份双面", files);
assert.equal(isReady(outOfRange), false);
assert(outOfRange.issues.some(issue => issue.type === "reference"));

const conflict = parseRules("第一个文件单面，第一个文件双面，别的双面", files);
assert.equal(isReady(conflict), false);
assert(conflict.issues.some(issue => issue.type === "conflict"));

const globalException = parseRules("全部黑白双面，第二个彩色单面", files);
assert.deepEqual(globalException.items.map(({ color, sides }) => [color, sides]), [
  ["bw", "double"], ["color", "single"], ["bw", "double"],
]);

console.log("解析验收样例通过");
