export enum TokenType {
  STRING,
  FLAG,
}

export interface Token {
  lexeme: string;
  type: TokenType;
  /** true when this STRING token is the inline value of `--flag=value` */
  inline?: boolean;
}

// machine-readable reasons a parse failed, so CLI authors can branch on the code
// instead of matching on message text
export type ParseErrorCode =
  | "UNKNOWN_FLAG" // an unrecognized flag was seen
  | "MISSING_VALUE" // a value-taking option had no value
  | "INVALID_BOOLEAN" // an explicit boolean value was not true/false/0/1
  | "TYPE_MISMATCH" // a value did not match its declared number/int/float type
  | "RANGE" // a numeric option value was outside its min/max
  | "REQUIRED" // a required option was omitted
  | "ARG_COUNT" // the positional argument count was outside min/max
  | "HELP_REQUESTED"; // the built-in help flag was seen; the message holds the help text

export interface ParseErrorDetails {
  /** the flag as the user typed it, e.g. "--file" */
  flag?: string;
  /** the option's config key, when the error is tied to a declared option */
  optionKey?: string;
  /** every declared alias in display form, e.g. ["-f", "--file"] (for UNKNOWN_FLAG) */
  validFlags?: string[];
}

export class ParseError extends Error {
  readonly code: ParseErrorCode;
  readonly flag?: string;
  readonly optionKey?: string;
  readonly validFlags?: string[];

  constructor(code: ParseErrorCode, message: string, details?: ParseErrorDetails) {
    super(message);
    this.name = "ParseError";
    this.code = code;
    if (details?.flag !== undefined) this.flag = details.flag;
    if (details?.optionKey !== undefined) this.optionKey = details.optionKey;
    if (details?.validFlags !== undefined) this.validFlags = details.validFlags;
  }
}

// strict decimal number: optional sign, digits with optional fraction, optional exponent.
// unlike parseFloat/Number this rejects partial input like "12abc", "0x10" or ""
const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
// strict integer: optional sign followed by digits only, e.g. "0", "-5", "+42"
const INT_PATTERN = /^[+-]?\d+$/;

// numeric option/argument types; in JavaScript int and float both parse to number,
// they only differ in what input is accepted
type NumericType = "number" | "int" | "float";

function isNumericType(type: unknown): type is NumericType {
  return typeof type === "string" && (type === "number" || type === "int" || type === "float");
}

function parseNumeric(type: NumericType, lexeme: string): number {
  const pattern = type === "int" ? INT_PATTERN : NUMBER_PATTERN;
  return pattern.test(lexeme) ? Number(lexeme) : NaN;
}

// choices mode: the raw lexeme must exactly match one of the declared choices;
// the matched choice itself is returned, so numeric choices yield numbers.
// matching is strict, so "+2" is not "2".
function matchChoice(choices: Choices, lexeme: string): string | number | undefined {
  return choices.find((choice) => String(choice) === lexeme);
}

// human-readable choices list, e.g. "json, xml"
function formatChoices(choices: Choices): string {
  return choices.map(String).join(", ");
}

// display a declared type in help: scalars as-is, choices as a "|"-joined union
// (typeof, not Array.isArray: readonly arrays don't narrow out with isArray)
function formatTypePlaceholder(type: OptionType | ArgumentType | Choices): string {
  return typeof type === "string" ? type : type.join("|");
}

function numericTypeName(type: NumericType): string {
  if (type === "int") return "an integer";
  if (type === "float") return "a float";
  return "a number";
}

// display an alias the way users type it: single char -> -x, longer -> --xyz
function formatFlagDisplay(alias: string): string {
  const bare = alias.replace(/^-+/, "");
  return bare.length === 1 ? `-${bare}` : `--${bare}`;
}

// human-readable min/max note, or null when neither is set
function formatRange(min?: number, max?: number): string | null {
  if (min !== undefined && max !== undefined) return `${min}-${max}`;
  if (min !== undefined) return `>= ${min}`;
  if (max !== undefined) return `<= ${max}`;
  return null;
}

export function tokenize(inputs: string[]) {
  const tokens: Token[] = [];
  let endOfFlags = false;

  for (const _input of inputs) {
    const input = _input.trim();
    let currentCharacterIndex = 0;

    // "--" ends flag parsing; everything after it is a positional argument
    if (!endOfFlags && input === "--") {
      endOfFlags = true;
      continue;
    }

    // a leading "-" marks a flag, unless the token is a (negative) number
    const isFlag = !endOfFlags && input.startsWith("-") && !NUMBER_PATTERN.test(input);

    if (isFlag) {
      // detect the name of the flag
      let flag = "";
      let hasInlineValue = false;

      // we're going to parse until either we hit the end of a equals
      while (currentCharacterIndex < input.length) {
        const currentCharacter = input[currentCharacterIndex++];

        if (currentCharacter === "=") {
          hasInlineValue = true;
          break;
        } else flag += currentCharacter;
      }

      tokens.push({ lexeme: flag, type: TokenType.FLAG });

      // everything after the first "=" is the inline value, even when empty
      if (hasInlineValue) {
        let value = "";
        while (currentCharacterIndex < input.length) value += input[currentCharacterIndex++];
        tokens.push({ lexeme: value, type: TokenType.STRING, inline: true });
      }
      continue;
    }

    if (currentCharacterIndex != input.length) {
      let lexeme = "";
      while (currentCharacterIndex < input.length) lexeme += input[currentCharacterIndex++];
      tokens.push({ lexeme, type: TokenType.STRING });
    }
  }

  return tokens;
}

export type OptionType = "boolean" | "string" | "number" | "int" | "float";
export type ArgumentType = "string" | "number" | "int" | "float";

// an array of allowed values; behaves like a string/number enum. The type layer
// infers it as a union of the declared literals, e.g. "json" | "xml".
export type Choices = readonly (string | number)[];

// multi defaults to false and type defaults to string, optional defaults to false
export type Option = {
  aliases: readonly string[];
  description: string;
  type?: OptionType | Choices;
  multi?: boolean;
  optional?: boolean;
  min?: number;
  max?: number;
  default?: string | number | boolean;
};
export type Arguments = {
  name: string;
  description: string;
  type?: ArgumentType | Choices;
  min?: number;
  max?: number;
};

// one entry of the array form of `arguments`: ordered positional arguments, each
// with its own type. Only the last position may be variadic and consume 0..n values.
export type ArgumentPosition = {
  name: string;
  description: string;
  type?: ArgumentType | Choices;
  variadic?: boolean;
};

export interface HelpOptions {
  /** flags that request help; defaults to ["h", "help"] */
  aliases?: readonly string[];
  /** program name used in the usage line of the help text */
  programName?: string;
}

export interface CommandOptions {
  /** a single positional definition, or ordered positions (variadic only on the last) */
  arguments?: Arguments | ArgumentPosition[];
  options?: { [key: string]: Option };
  /** enable built-in -h/--help; a help flag throws ParseError(HELP_REQUESTED) with the help text */
  help?: boolean | HelpOptions;
}

// prettier-ignore
export type GetBaseType<T extends "boolean" | "string" | "number" | "int" | "float" | Choices | undefined> =
  // a choices array infers as the union of its declared literals, e.g. "json" | "xml"
  T extends readonly (infer _C extends string | number)[] ? _C
    : T extends "boolean" ? boolean
      : T extends "number" | "int" | "float" ? number
        : string;

// prettier-ignore
type HandleOption<T> = T extends Option 
  ? (T["multi"] extends true 
      ? (T["optional"] extends true ? (GetBaseType<T["type"]>[] | undefined) : GetBaseType<T["type"]>[] )
      : T["optional"] extends true ? (GetBaseType<T["type"]> | undefined) : GetBaseType<T["type"]> )
  : never;

// the value type of one position; without an explicit `type` the runtime defaults to string
// prettier-ignore
type PositionValueType<P> = P extends { type: infer _T extends ArgumentType | Choices } ? GetBaseType<_T> : string;

// map ordered positions to a tuple of value types; a variadic (last) position
// contributes a rest element, e.g. [string, ...number[]]
// prettier-ignore
type PositionTuple<Ps extends readonly unknown[]> = Ps extends readonly [infer First, ...infer Rest]
  ? First extends { variadic: true }
    ? [...PositionValueType<First>[], ...PositionTuple<Rest>]
    : [PositionValueType<First>, ...PositionTuple<Rest>]
  : [];

// the args type for either arguments form: the array form maps to a tuple, the
// single-definition form keeps a flat array. When it is omitted there are no
// positional arguments at runtime (never[]).
// prettier-ignore
type ArgsOf<Args> = Args extends readonly unknown[]
  ? PositionTuple<Args>
  : Args extends { name: string }
    ? Args extends { type: infer _T extends ArgumentType | Choices }
      ? GetBaseType<_T>[]
      : string[]
    : never;

export type ParseResult<T extends CommandOptions> = {
  args: ArgsOf<T["arguments"]>;
  opts: { [key in keyof T["options"]]: HandleOption<T["options"][key]> };
};

export type MergeCommandOptions<Parent extends CommandOptions, Child extends CommandOptions> = {
  arguments: Parent["arguments"];
  // the child overrides parent options with the same key instead of intersecting them
  options: Child["options"] extends undefined
    ? Parent["options"]
    : Omit<Parent["options"], keyof Child["options"]> & Child["options"];
  // help config is inherited from the parent; extend() only layers options
  help: Parent["help"];
};

export type Parser<T extends CommandOptions> = ((args: string[]) => ParseResult<T>) & {
  extend: <const I extends Pick<CommandOptions, "options">>(opts: I) => Parser<MergeCommandOptions<T, I>>;
  buildHelp: (programName?: string) => string;
};

export function create_command<const T extends CommandOptions>(opts: T): Parser<T> {
  // resolve the help config once; null when help is disabled
  const helpOptions = typeof opts.help === "object" ? opts.help : {};
  const helpConfig: { aliases: readonly string[]; programName?: string } | null =
    opts.help === undefined || opts.help === false
      ? null
      : { aliases: helpOptions.aliases ?? ["h", "help"], programName: helpOptions.programName };

  // dev-time config validation: mistakes should surface at startup, not mid-parse
  if (helpConfig !== null && opts.options !== undefined) {
    for (const key in opts.options) {
      for (const alias of opts.options[key].aliases) {
        const clash = helpConfig.aliases.find((helpAlias) => helpAlias.replace(/^-+/, "") === alias.replace(/^-+/, ""));
        if (clash !== undefined)
          throw new Error(
            `Help flag ${formatFlagDisplay(clash)} collides with alias ${formatFlagDisplay(alias)} of option "${key}"`,
          );
      }
    }
  }
  // choices arrays must be non-empty; a declared default must be one of the choices
  if (opts.options !== undefined) {
    for (const key in opts.options) {
      const { type, default: defaultValue } = opts.options[key];
      if (!Array.isArray(type)) continue;
      if (type.length === 0) throw new Error(`Option "${key}" has an empty choices array`);
      if (defaultValue !== undefined && !type.some((choice) => String(choice) === String(defaultValue)))
        throw new Error(
          `Default ${JSON.stringify(defaultValue)} of option "${key}" is not one of the choices ${formatChoices(type)}`,
        );
    }
  }
  if (Array.isArray(opts.arguments)) {
    const positions = opts.arguments;
    positions.forEach((position, index) => {
      if (position.variadic === true && index < positions.length - 1)
        throw new Error(`Positional argument "${position.name}" is variadic but is not the last position`);
      if (Array.isArray(position.type) && position.type.length === 0)
        throw new Error(`Positional argument "${position.name}" has an empty choices array`);
    });
  } else if (
    opts.arguments !== undefined &&
    Array.isArray(opts.arguments.type) &&
    opts.arguments.type.length === 0
  ) {
    throw new Error(`Argument "${opts.arguments.name}" has an empty choices array`);
  }

  function getOptionByFlag(str: string) {
    const optionsConfig = opts.options;
    if (optionsConfig === undefined) return null;

    // normalize leading dashes so --flag, -flag and flag all match.
    // only declared aliases match; an option's key is NOT an implicit alias
    const normalized = str.replace(/^-+/, "");
    for (const key in optionsConfig) {
      const details = optionsConfig[key];
      if (details.aliases.some((alias) => alias.replace(/^-+/, "") === normalized)) return [key, details] as const;
    }

    return null;
  }

  function buildArgsOpts(parameters: Token[]): { opts: any; args: any } {
    const optionsConfig = opts.options;
    const argumentsConfig = opts.arguments;
    if (optionsConfig === undefined && argumentsConfig === undefined) return { opts: {}, args: [] };

    const rawArguments = [] as (string | number)[];
    // array-form position lexemes; converted to their declared types only after
    // the count check, so count errors win over type errors
    const rawLexemes: string[] = [];
    const rawOpts = {} as any;

    let currentParameterIndex = 0;
    const hasNextParameter = () => currentParameterIndex < parameters.length;
    const getNextParameter = () => {
      if (hasNextParameter()) return parameters[currentParameterIndex++];
      else throw new Error("No next parameter");
    };

    nextParameter: while (hasNextParameter()) {
      const parameter = getNextParameter();
      if (parameter.type === TokenType.STRING) {
        if (argumentsConfig === undefined) continue nextParameter;

        // array form: keep the raw lexeme, typed conversion happens after the count check
        if (Array.isArray(argumentsConfig)) {
          rawLexemes.push(parameter.lexeme);
          continue nextParameter;
        }

        const { type = "string" } = argumentsConfig;
        let value: string | number = parameter.lexeme;
        if (isNumericType(type)) {
          const numeric = parseNumeric(type, parameter.lexeme);
          if (isNaN(numeric))
            throw new ParseError("TYPE_MISMATCH", `Expected ${numericTypeName(type)} but got ${parameter.lexeme}`);
          value = numeric;
        } else if (Array.isArray(type)) {
          const choice = matchChoice(type, parameter.lexeme);
          if (choice === undefined)
            throw new ParseError(
              "TYPE_MISMATCH",
              `Expected one of ${formatChoices(type)} but got ${parameter.lexeme}`,
            );
          value = choice;
        }
        rawArguments.push(value);
        continue nextParameter;
      }

      // Try to find a candidate for the flag, if none is found then the flag is unknown
      const optionCandidate = getOptionByFlag(parameter.lexeme);
      if (optionCandidate == null) {
        const valid_options = optionsConfig == null ? [] : Object.values(optionsConfig).flatMap((o) => o.aliases);
        throw new ParseError(
          "UNKNOWN_FLAG",
          `Unknown flag ${parameter.lexeme}. Valid options: ${valid_options.map((a) => "--" + a).join(", ")}`,
          { flag: parameter.lexeme, validFlags: valid_options.map(formatFlagDisplay) },
        );
      }

      const [optionName, optionDetails] = optionCandidate;
      if (optionDetails.type === "boolean") {
        // Support explicit values like --flag=false; a bare flag means true.
        // Only an inline value (after "=") is consumed, so a bare flag never
        // swallows the next positional argument
        if (hasNextParameter() && parameters[currentParameterIndex].inline) {
          const value = getNextParameter().lexeme;
          if (value !== "true" && value !== "false" && value !== "0" && value !== "1")
            throw new ParseError(
              "INVALID_BOOLEAN",
              `Option ${parameter.lexeme} expected a boolean value but got ${value}`,
              { flag: parameter.lexeme },
            );
          rawOpts[optionName] = value === "true" || value === "1";
        } else {
          rawOpts[optionName] = true;
        }
        continue nextParameter;
      } else {
        // its either a string or number, which is the next token in the list
        if (!hasNextParameter())
          throw new ParseError("MISSING_VALUE", `Option ${parameter.lexeme} requires a value`, {
            flag: parameter.lexeme,
          });

        const nextParameter = getNextParameter();
        if (nextParameter.type === TokenType.FLAG)
          throw new ParseError("MISSING_VALUE", `Option ${parameter.lexeme} requires a value`, {
            flag: parameter.lexeme,
          });

        // Create the value based on the type and if multiple can exist
        const { multi = false, type = "string" } = optionDetails;
        let value: string | number = nextParameter.lexeme;
        if (isNumericType(type)) {
          const numeric = parseNumeric(type, nextParameter.lexeme);
          if (isNaN(numeric))
            throw new ParseError(
              "TYPE_MISMATCH",
              `Option ${parameter.lexeme} expected ${numericTypeName(type)} but got ${nextParameter.lexeme}`,
              { flag: parameter.lexeme },
            );
          value = numeric;
        } else if (Array.isArray(type)) {
          const choice = matchChoice(type, nextParameter.lexeme);
          if (choice === undefined)
            throw new ParseError(
              "TYPE_MISMATCH",
              `Option ${parameter.lexeme} expected one of ${formatChoices(type)} but got ${nextParameter.lexeme}`,
              { flag: parameter.lexeme },
            );
          value = choice;
        }

        if (multi === false) rawOpts[optionName] = value;
        else rawOpts[optionName] = rawOpts[optionName] ? [...(rawOpts[optionName] as string[]), value] : [value];
      }
    }

    // Validate the options and make sure that everything is filled
    if (Array.isArray(argumentsConfig)) {
      // a variadic last position takes 0..n values; every other position exactly one
      const variadicLast = argumentsConfig.length > 0 && argumentsConfig[argumentsConfig.length - 1].variadic === true;
      const min = variadicLast ? argumentsConfig.length - 1 : argumentsConfig.length;
      if (rawLexemes.length < min)
        throw new ParseError("ARG_COUNT", `Expected at least ${min} arguments but got ${rawLexemes.length}`);
      if (!variadicLast && rawLexemes.length > argumentsConfig.length)
        throw new ParseError(
          "ARG_COUNT",
          `Expected at most ${argumentsConfig.length} arguments but got ${rawLexemes.length}`,
        );
      // counts are valid now, so convert each lexeme with its position's declared type
      rawArguments.push(
        ...rawLexemes.map((lexeme, index) => {
          const position =
            index < argumentsConfig.length ? argumentsConfig[index] : argumentsConfig[argumentsConfig.length - 1];
          const { type = "string" } = position;
          if (isNumericType(type)) {
            const numeric = parseNumeric(type, lexeme);
            if (isNaN(numeric))
              throw new ParseError(
                "TYPE_MISMATCH",
                `Expected ${numericTypeName(type)} for ${position.name} but got ${lexeme}`,
              );
            return numeric;
          }
          if (Array.isArray(type)) {
            const choice = matchChoice(type, lexeme);
            if (choice === undefined)
              throw new ParseError(
                "TYPE_MISMATCH",
                `Expected one of ${formatChoices(type)} for ${position.name} but got ${lexeme}`,
              );
            return choice;
          }
          return lexeme;
        }),
      );
    } else if (argumentsConfig !== undefined) {
      const { min, max } = argumentsConfig;

      // note: use !== undefined, not truthiness, so min/max of 0 are enforced
      if (min !== undefined && rawArguments.length < min)
        throw new ParseError("ARG_COUNT", `Expected at least ${min} arguments but got ${rawArguments.length}`);
      if (max !== undefined && rawArguments.length > max)
        throw new ParseError("ARG_COUNT", `Expected at most ${max} arguments but got ${rawArguments.length}`);
    }

    if (optionsConfig !== undefined) {
      for (const key in optionsConfig) {
        const {
          multi = false,
          type = "string",
          optional = false,
          aliases,
          min,
          max,
          default: defaultValue,
        } = optionsConfig[key];
        let value = rawOpts[key];
        // a multi option always resolves to an array, including its default
        if (value === undefined && defaultValue !== undefined) value = multi ? [defaultValue] : defaultValue;
        rawOpts[key] = value;
        const variants = aliases.join(", ");

        if (value == undefined && optional == false)
          throw new ParseError(
            "REQUIRED",
            `Option ${formatFlagDisplay(key)} is required. Provide using ${aliases
              .map(formatFlagDisplay)
              .join(", ")}`,
            { optionKey: key },
          );

        if (isNumericType(type) && value !== undefined) {
          const values = Array.isArray(value) ? value : [value];
          for (const v of values) {
            if (min !== undefined && v < min)
              throw new ParseError("RANGE", `Option ${variants} must be at least ${min} but got ${v}`, {
                optionKey: key,
              });
            if (max !== undefined && v > max)
              throw new ParseError("RANGE", `Option ${variants} must be at most ${max} but got ${v}`, {
                optionKey: key,
              });
          }
        }
      }
    }

    return { args: rawArguments, opts: rawOpts };
  }

  function parse(_args: string[]) {
    const parameters = tokenize(_args.filter((e) => e.length > 0));

    // help short-circuits everything: it is checked before unknown flags, missing
    // values and validation. Only FLAG tokens can match, so after "--" the help
    // flags are positional again (tokenize has already handled that).
    if (helpConfig !== null) {
      for (const token of parameters) {
        if (token.type !== TokenType.FLAG) continue;
        const normalized = token.lexeme.replace(/^-+/, "");
        if (helpConfig.aliases.some((helpAlias) => helpAlias.replace(/^-+/, "") === normalized))
          throw new ParseError("HELP_REQUESTED", buildHelp(helpConfig.programName));
      }
    }

    return buildArgsOpts(parameters) as ParseResult<T>;
  }

  function extend<const I extends Pick<CommandOptions, "options">>(
    child_opts: I,
  ): Parser<MergeCommandOptions<T, I>> {
    // the child's options win over the parent's for any shared key at runtime
    const mergedOptions = {
      ...(opts.options ?? {}),
      ...(child_opts.options ?? {}),
    } as MergeCommandOptions<T, I>["options"];
    // positional arguments and help config carry over; extend only layers options
    return create_command<MergeCommandOptions<T, I>>({
      arguments: opts.arguments,
      options: mergedOptions,
      help: opts.help,
    });
  }

  function buildHelp(programName = "command"): string {
    const argumentsConfig = opts.arguments;
    const optionsConfig = opts.options;

    // usage line: program name, [options] when options or help exist, positions when configured
    const usage = [programName];
    if (optionsConfig !== undefined || helpConfig !== null) usage.push("[options]");
    if (Array.isArray(argumentsConfig)) {
      for (const position of argumentsConfig)
        usage.push(`<${position.name}>${position.variadic === true ? "..." : ""}`);
    } else if (argumentsConfig !== undefined) {
      usage.push(`<${argumentsConfig.name}>`);
    }
    const lines = [`Usage: ${usage.join(" ")}`];

    if (Array.isArray(argumentsConfig)) {
      // left column: position name, its value type, and a "..." marker for variadic
      const lefts = argumentsConfig.map(
        (p) => `${p.name} <${formatTypePlaceholder(p.type ?? "string")}>${p.variadic === true ? "..." : ""}`,
      );
      const width = lefts.reduce((w, left) => Math.max(w, left.length), 0);
      lines.push("", "Arguments:");
      argumentsConfig.forEach((p, i) => {
        const notes = p.variadic === true ? ["variadic"] : [];
        const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
        lines.push(`  ${lefts[i].padEnd(width)}  ${p.description}${suffix}`.trimEnd());
      });
    } else if (argumentsConfig !== undefined) {
      const range = formatRange(argumentsConfig.min, argumentsConfig.max);
      const notes = range !== null ? ` (${range})` : "";
      lines.push("", "Arguments:", `  ${argumentsConfig.name}${notes}  ${argumentsConfig.description}`.trimEnd());
    }

    // help flags are listed with the options; they are not declared options themselves
    const helpLeft = helpConfig !== null ? helpConfig.aliases.map(formatFlagDisplay).join(", ") : null;
    if (optionsConfig !== undefined || helpLeft !== null) {
      const entries = Object.entries(optionsConfig ?? {});
      // left column: declared aliases (the key is not an implicit alias) + value placeholder
      const lefts = entries.map(([, o]) => {
        const flags = [...new Set(o.aliases.map(formatFlagDisplay))].join(", ");
        const type = o.type ?? "string";
        const value = type === "boolean" ? "" : ` <${formatTypePlaceholder(type)}>${o.multi ? "..." : ""}`;
        return `${flags}${value}`;
      });
      if (helpLeft !== null) lefts.push(helpLeft);
      const width = lefts.reduce((w, left) => Math.max(w, left.length), 0);

      lines.push("", "Options:");
      entries.forEach(([, o], i) => {
        const notes: string[] = [];
        if (o.optional) notes.push("optional");
        if (o.multi) notes.push("repeatable");
        // ranges are only enforced for numeric types, so only advertise them there
        if (isNumericType(o.type ?? "string")) {
          const range = formatRange(o.min, o.max);
          if (range !== null) notes.push(range);
        }
        if (o.default !== undefined) notes.push(`default: ${JSON.stringify(o.default)}`);
        const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
        lines.push(`  ${lefts[i].padEnd(width)}  ${o.description}${suffix}`.trimEnd());
      });
      if (helpLeft !== null) lines.push(`  ${helpLeft.padEnd(width)}  show usage information`);
    }

    return lines.join("\n");
  }

  parse.extend = extend;
  parse.buildHelp = buildHelp;
  return parse as Parser<T>;
}
