// Minimal YAML reader for the manifest subset this repo authors: block maps,
// block sequences, quoted and plain scalars, comments. It throws on anything else
// rather than guessing, so a malformed manifest fails the build.
function scalar(raw) {
  let v = raw.trim();
  const quoted = (v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"));
  if (quoted) v = v.slice(1, -1);
  if (quoted) return v; // a quoted scalar stays a string: version: "1" is not the number 1
  // Flow sequences such as intents: [A, B] are a list to every real YAML parser, so they must
  // not arrive as the literal text "[A, B]" here.
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => {
      const t = item.trim();
      const q = (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"));
      return q ? t.slice(1, -1) : t;
    }).filter((item) => item !== '');
  }
  if (v.startsWith('{')) throw new Error(`flow mappings are not supported: ${v}`);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

export function parseYaml(text) {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/(^|\s)#.*$/, '').replace(/\s+$/, ''))
    .filter((l) => l.trim());
  const indentOf = (l) => l.match(/^ */)[0].length;
  let i = 0;

  function parseBlock(minIndent) {
    if (i >= lines.length) return null;
    const ind = indentOf(lines[i]);
    if (ind < minIndent) return null;
    if (lines[i].trim().startsWith('- ')) {
      const arr = [];
      while (i < lines.length && indentOf(lines[i]) === ind && lines[i].trim().startsWith('- ')) {
        const rest = lines[i].trim().slice(2);
        const ci = rest.indexOf(':');
        if (ci > 0 && !/^["']/.test(rest)) {
          const obj = {};
          obj[rest.slice(0, ci).trim()] = scalar(rest.slice(ci + 1));
          i += 1;
          while (i < lines.length && indentOf(lines[i]) > ind && !lines[i].trim().startsWith('- ')) {
            const line = lines[i].trim();
            const k = line.slice(0, line.indexOf(':')).trim();
            const v = line.slice(line.indexOf(':') + 1).trim();
            i += 1;
            obj[k] = v ? scalar(v) : parseBlock(ind + 1);
          }
          arr.push(obj);
        } else {
          arr.push(scalar(rest));
          i += 1;
        }
      }
      return arr;
    }
    const obj = {};
    while (i < lines.length && indentOf(lines[i]) === ind) {
      const line = lines[i].trim();
      const ci = line.indexOf(':');
      if (ci < 0) throw new Error(`line ${i + 1} is not a mapping: ${line}`);
      const k = line.slice(0, ci).trim();
      const v = line.slice(ci + 1).trim();
      i += 1;
      obj[k] = v ? scalar(v) : parseBlock(ind + 1);
    }
    return obj;
  }

  const doc = parseBlock(0);
  if (i !== lines.length) throw new Error(`trailing content at line ${i + 1}: ${lines[i]}`);
  return doc;
}

