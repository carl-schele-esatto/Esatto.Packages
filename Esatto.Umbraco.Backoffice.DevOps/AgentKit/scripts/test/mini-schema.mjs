// A small JSON Schema checker, for the one schema the kit has (results.schema.json). The kit has no packages, so this is what reads it.
// It knows exactly the keywords that file uses and throws on any other, so that a keyword added to the schema without being checked here
// does not pass silently. Not a test file itself.

const KNOWN = new Set([
  '$schema', '$id', '$defs', '$ref', 'title', 'description', 'type', 'enum', 'const', 'required', 'properties', 'additionalProperties',
  'items', 'minimum', 'maxLength', 'minLength', 'maxItems', 'pattern', 'uniqueItems', 'oneOf',
]);

const typeOf = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
};

/** The problems of `value` against `schema`, as a list of strings (empty when it fits). `root` is where `$ref`s start from. */
export function problems(value, schema, root = schema, path = '$') {
  for (const keyword of Object.keys(schema)) if (!KNOWN.has(keyword)) throw new Error(`mini-schema does not know the keyword ${keyword}`);

  if (schema.$ref !== undefined) {
    const target = schema.$ref.replace(/^#\//, '').split('/').reduce((node, part) => node?.[part], root);
    if (!target) throw new Error(`mini-schema cannot find ${schema.$ref}`);
    return problems(value, target, root, path);
  }

  if (schema.oneOf) {
    const fitting = schema.oneOf.filter((option) => problems(value, option, root, path).length === 0);
    return fitting.length === 1 ? [] : [`${path}: fits ${fitting.length} of the ${schema.oneOf.length} options, not exactly one`];
  }

  const found = [];
  const actual = typeOf(value);

  if (schema.type !== undefined) {
    const allowed = [schema.type].flat();
    const fits = allowed.includes(actual) || (actual === 'integer' && allowed.includes('number'));
    if (!fits) return [`${path}: is ${actual}, not ${allowed.join(' or ')}`];
  }
  if (schema.enum && !schema.enum.includes(value)) found.push(`${path}: is not one of ${schema.enum.join(', ')}`);
  if (schema.const !== undefined && value !== schema.const) found.push(`${path}: is not ${schema.const}`);

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) found.push(`${path}: is under ${schema.minimum}`);
  }

  if (typeof value === 'string') {
    if (schema.maxLength !== undefined && value.length > schema.maxLength) found.push(`${path}: is longer than ${schema.maxLength}`);
    if (schema.minLength !== undefined && value.length < schema.minLength) found.push(`${path}: is shorter than ${schema.minLength}`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) found.push(`${path}: does not match ${schema.pattern}`);
  }

  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) found.push(`${path}: has more than ${schema.maxItems} items`);
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) found.push(`${path}: has an item twice`);
    if (schema.items) value.forEach((item, index) => found.push(...problems(item, schema.items, root, `${path}[${index}]`)));
  }

  if (actual === 'object') {
    for (const name of schema.required ?? []) if (!(name in value)) found.push(`${path}: lacks ${name}`);
    for (const [name, part] of Object.entries(schema.properties ?? {})) if (name in value) found.push(...problems(value[name], part, root, `${path}.${name}`));
    if (schema.additionalProperties === false) {
      for (const name of Object.keys(value)) if (!(name in (schema.properties ?? {}))) found.push(`${path}: has ${name}, which is not in the schema`);
    }
  }

  return found;
}
