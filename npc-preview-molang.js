const TOKEN = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|('(?:\\\\.|[^'\\\\])*')|([a-z_][a-z0-9_.]*)|(&&|\\|\\||==|!=|<=|>=|[()+\\-*/%,?:!<>]))/iy;

function number(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Invalid Molang numeric value.");
  return value;
}
function truthy(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.length > 0;
  return false;
}
function finite(value) {
  if (!Number.isFinite(value)) throw new Error("Invalid Molang result.");
  return value;
}

export function evaluateTransformMolang(source, context = {}) {
  if (typeof source !== "string" || source.length === 0 || source.length > 512) {
    throw new Error("Molang expression is empty or too long.");
  }
  const tokens = [];
  let cursor = 0;
  while (cursor < source.length) {
    if (/\s/.test(source[cursor])) { cursor++; continue; }
    TOKEN.lastIndex = cursor;
    const match = TOKEN.exec(source);
    if (!match) throw new Error("Unsupported Molang transform expression.");
    tokens.push(match[1] ?? match[2] ?? match[3] ?? match[4]);
    cursor = TOKEN.lastIndex;
    if (tokens.length > 128) throw new Error("Molang expression exceeds the token limit.");
  }
  let index = 0;
  const peek = () => tokens[index];
  const take = (expected) => {
    const token = tokens[index++];
    if (expected !== undefined && token !== expected) throw new Error("Invalid Molang expression.");
    return token;
  };
  const parseConditional = () => {
    const condition = parseOr();
    if (peek() !== "?") return condition;
    take("?");
    const yes = parseConditional();
    take(":");
    const no = parseConditional();
    return truthy(condition) ? yes : no;
  };
  const parseOr = () => {
    let value = parseAnd();
    while (peek() === "||") { take(); const right = parseAnd(); value = truthy(value) || truthy(right); }
    return value;
  };
  const parseAnd = () => {
    let value = parseEquality();
    while (peek() === "&&") { take(); const right = parseEquality(); value = truthy(value) && truthy(right); }
    return value;
  };
  const parseEquality = () => {
    let value = parseComparison();
    while (peek() === "==" || peek() === "!=") {
      const op = take(), right = parseComparison();
      value = op === "==" ? value === right : value !== right;
    }
    return value;
  };
  const parseComparison = () => {
    let value = parseAdditive();
    while (["<", "<=", ">", ">="].includes(peek())) {
      const op = take(), right = number(parseAdditive()), left = number(value);
      value = op === "<" ? left < right : op === "<=" ? left <= right : op === ">" ? left > right : left >= right;
    }
    return value;
  };
  const parseAdditive = () => {
    let value = parseMultiplicative();
    while (peek() === "+" || peek() === "-") {
      const op = take(), right = number(parseMultiplicative()), left = number(value);
      value = finite(op === "+" ? left + right : left - right);
    }
    return value;
  };
  const parseMultiplicative = () => {
    let value = parseUnary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = take(), right = number(parseUnary()), left = number(value);
      if ((op === "/" || op === "%") && right === 0) throw new Error("Molang division by zero.");
      value = finite(op === "*" ? left * right : op === "/" ? left / right : left % right);
    }
    return value;
  };
  const parseUnary = () => {
    if (peek() === "!") { take(); return !truthy(parseUnary()); }
    if (peek() === "-") { take(); return finite(-number(parseUnary())); }
    if (peek() === "+") { take(); return number(parseUnary()); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    const token = take();
    if (token === undefined) throw new Error("Incomplete Molang expression.");
    if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) return Number(token);
    if (token.startsWith("'") && token.endsWith("'")) {
      return token.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
    }
    if (token === "(") { const value = parseConditional(); take(")"); return value; }
    const id = token.toLowerCase();
    if (id === "true") return true;
    if (id === "false") return false;
    if (/^(?:q|query)\.property$/.test(id)) {
      take("(");
      const property = parseConditional();
      take(")");
      if (typeof property !== "string") throw new Error("Molang property query requires a string literal.");
      return context.properties?.[property] ?? false;
    }
    if (id.startsWith("math.") && peek() === "(") {
      take("(");
      const args = [];
      if (peek() !== ")") {
        do {
          args.push(number(parseConditional()));
          if (peek() !== ",") break;
          take(",");
        } while (true);
      }
      take(")");
      const functions = {
        "math.abs": [1, (a) => Math.abs(a[0])],
        "math.ceil": [1, (a) => Math.ceil(a[0])],
        "math.floor": [1, (a) => Math.floor(a[0])],
        "math.round": [1, (a) => Math.round(a[0])],
        "math.sqrt": [1, (a) => Math.sqrt(a[0])],
        "math.sin": [1, (a) => Math.sin(a[0] * Math.PI / 180)],
        "math.cos": [1, (a) => Math.cos(a[0] * Math.PI / 180)],
        "math.min": [[1, 2, 3, 4], (a) => Math.min(...a)],
        "math.max": [[1, 2, 3, 4], (a) => Math.max(...a)],
        "math.clamp": [3, (a) => Math.min(Math.max(a[0], a[1]), a[2])],
        "math.pow": [2, (a) => Math.pow(a[0], a[1])],
        "math.mod": [2, (a) => { if (a[1] === 0) throw new Error("Molang division by zero."); return a[0] % a[1]; }],
      };
      const spec = functions[id];
      if (!spec || (Array.isArray(spec[0]) ? !spec[0].includes(args.length) : spec[0] !== args.length)) {
        throw new Error("Unsupported Molang function or arity.");
      }
      return finite(spec[1](args));
    }
    const variables = {
      "q.anim_time": context.animTime ?? 0,
      "query.anim_time": context.animTime ?? 0,
      "q.life_time": context.lifeTime ?? 0,
      "query.life_time": context.lifeTime ?? 0,
      "q.target_x_rotation": context.targetXRotation ?? 0,
      "query.target_x_rotation": context.targetXRotation ?? 0,
      "q.target_y_rotation": context.targetYRotation ?? 0,
      "query.target_y_rotation": context.targetYRotation ?? 0,
    };
    if (Object.hasOwn(variables, id)) return number(variables[id]);
    throw new Error("Unsupported Molang query or variable.");
  };

  const result = parseConditional();
  if (index !== tokens.length) throw new Error("Unexpected trailing Molang tokens.");
  return typeof result === "boolean" ? Number(result) : number(result);
}
