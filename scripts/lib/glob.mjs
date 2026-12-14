// Tiny glob matcher: **, *, ?, {a,b}. A pattern with no "/" matches at any depth, like .gitignore.
const cache = new Map();

function body(glob) {
  let re = '';
  for (let i = 0; i < glob.length; ) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 3;
      } else {
        re += '.*';
        i += 2;
      }
    } else if (c === '*') {
      re += '[^/]*';
      i += 1;
    } else if (c === '?') {
      re += '[^/]';
      i += 1;
    } else if (c === '{' && glob.indexOf('}', i) > i) {
      const end = glob.indexOf('}', i);
      re += `(?:${glob.slice(i + 1, end).split(',').map(body).join('|')})`;
      i = end + 1;
    } else {
      re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return re;
}

export function globToRegExp(glob) {
  if (!cache.has(glob)) {
    const clean = glob.replace(/^\//, '');
    const anywhere = !clean.replace(/\/$/, '').includes('/');
    cache.set(glob, new RegExp(`^${anywhere ? '(?:.*/)?' : ''}${body(clean)}$`));
  }
  return cache.get(glob);
}

export const matchGlob = (path, glob) => globToRegExp(glob).test(path.replace(/\\/g, '/'));
