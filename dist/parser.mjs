const CHINESE_NUMBERS = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

function toNumber(value) {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === "十") return 10;
  if (value.startsWith("十")) return 10 + (CHINESE_NUMBERS[value[1]] ?? 0);
  if (value.includes("十")) {
    const [tens, ones] = value.split("十");
    return (CHINESE_NUMBERS[tens] ?? 0) * 10 + (CHINESE_NUMBERS[ones] ?? 0);
  }
  return CHINESE_NUMBERS[value] ?? NaN;
}

function clean(text) {
  return text
    .replace(/[（(]有彩印系列[）)]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitClauses(text) {
  return clean(text).split(/[，,。；;！!？?\n]+/).map(x => x.trim()).filter(Boolean);
}

function fileIndex(clause) {
  const match = clause.match(/第\s*([一二两三四五六七八九十\d]+)\s*(?:个|份|项)?\s*(?:文件|文档)?/)
    || clause.match(/(?:文件|文档)\s*([一二两三四五六七八九十\d]+)/);
  if (match) return toNumber(match[1]) - 1;
  if (/最后(?:一|1)(?:个|份)?/.test(clause)) return -2;
  return null;
}

function valuesIn(clause) {
  const bw = /黑白|普通(?:打印)?/.test(clause);
  const color = /彩色|彩印/.test(clause);
  const single = /单面/.test(clause);
  const double = /双面/.test(clause);
  const copiesMatch = clause.match(/(?:每(?:份|个)|各|打印)\s*([一二两三四五六七八九十\d]+)\s*份(?!文件)/);
  return {
    color: bw && color ? "conflict" : color ? "color" : bw ? "bw" : null,
    sides: single && double ? "conflict" : single ? "single" : double ? "double" : null,
    copies: copiesMatch ? toNumber(copiesMatch[1]) : null,
  };
}

function scopeOf(clause) {
  const index = fileIndex(clause);
  if (index !== null) return { kind: "file", index };
  if (/别的|其他|其它|其余|剩下(?:的)?/.test(clause)) return { kind: "rest" };
  return { kind: "all" };
}

export function parseRules(text, files) {
  const items = files.map((file, index) => ({
    id: file.id ?? String(index + 1),
    name: file.name ?? `文件 ${index + 1}`,
    color: "bw",
    sides: null,
    copies: 1,
    origin: { color: "default", sides: "missing", copies: "default" },
  }));
  const issues = [];
  const clauses = splitClauses(text);
  const parsed = clauses.map(clause => ({ clause, scope: scopeOf(clause), values: valuesIn(clause) }))
    .filter(part => Object.values(part.values).some(value => value !== null));
  const referenced = new Set();
  for (const part of parsed) {
    if (part.scope.kind !== "file") continue;
    const index = part.scope.index === -2 ? items.length - 1 : part.scope.index;
    part.scope.index = index;
    if (index < 0 || index >= items.length) {
      issues.push({ type: "reference", message: `“${part.clause}”提到的文件序号不在当前列表中。` });
    } else {
      referenced.add(index);
    }
  }
  const assignments = new Map();
  const apply = (part, indexes, rank) => {
    const { color, sides, copies } = part.values;
    for (const index of indexes) {
      const item = items[index];
      if (!item) continue;
      for (const [field, value] of Object.entries({ color, sides, copies })) {
        if (value === null) continue;
        if (value === "conflict" || !Number.isFinite(value) && field === "copies") {
          issues.push({ type: "conflict", message: `“${part.clause}”里的${field === "sides" ? "单双面" : field === "color" ? "颜色" : "份数"}要求互相矛盾。` });
          continue;
        }
        if (field === "copies" && (value < 1 || value > 99)) {
          issues.push({ type: "range", message: "打印份数需在 1 到 99 之间。" });
          continue;
        }
        const key = `${index}:${field}`;
        const old = assignments.get(key);
        if (old && old.rank === rank && old.value !== value) {
          issues.push({ type: "conflict", message: `${item.name}出现了两种不同的${field === "sides" ? "单双面" : field === "color" ? "颜色" : "份数"}要求，请确认。` });
          item[field] = field === "copies" ? 1 : null;
          item.origin[field] = "conflict";
          continue;
        }
        if (!old || rank >= old.rank) {
          item[field] = value;
          item.origin[field] = "parsed";
          assignments.set(key, { value, rank });
        }
      }
    }
  };
  for (const part of parsed.filter(x => x.scope.kind === "all")) {
    apply(part, items.map((_, i) => i), 0);
  }
  for (const part of parsed.filter(x => x.scope.kind === "rest")) {
    if (referenced.size === 0) {
      issues.push({ type: "reference", message: `“${part.clause}”中的“其他文件”缺少对应的例外文件。` });
      continue;
    }
    apply(part, items.map((_, i) => i).filter(i => !referenced.has(i)), 1);
  }
  for (const part of parsed.filter(x => x.scope.kind === "file")) {
    apply(part, [part.scope.index], 2);
  }
  if (items.length === 0) issues.push({ type: "files", message: "请先添加要设置的文件。" });
  const hasSettings = parsed.length > 0;
  const pickupMention = /(?:中午|下午|上午|晚上|早上|明天|今天|\d{1,2}\s*点|\d{1,2}:\d{2}).*(?:拿|取)|(?:拿|取).*(?:中午|下午|上午|晚上|早上|明天|今天|\d{1,2}\s*点|\d{1,2}:\d{2})/.test(text);
  if (pickupMention) issues.push({ type: "pickup", message: "已识别取件时间，但演示版不能预约或通知打印店。" });
  return { items, issues, hasSettings, clauses };
}

export function isReady(result) {
  return result.items.length > 0 && result.items.every(item => item.sides === "single" || item.sides === "double")
    && !result.issues.some(issue => issue.type === "conflict" || issue.type === "reference" || issue.type === "range");
}
