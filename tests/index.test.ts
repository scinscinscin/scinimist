import { describe, test, expect, expectTypeOf } from "vitest";
import { create_command, tokenize, TokenType, ParseError, type ParseErrorCode } from "../src/index";

// ---------------------------------------------------------------------------
// tokenize
// ---------------------------------------------------------------------------
describe("tokenize", () => {
  test("plain words become STRING tokens", () => {
    expect(tokenize(["hello", "world"])).toEqual([
      { lexeme: "hello", type: TokenType.STRING },
      { lexeme: "world", type: TokenType.STRING },
    ]);
  });

  test("dashed words become FLAG tokens", () => {
    expect(tokenize(["--flag", "-f"])).toEqual([
      { lexeme: "--flag", type: TokenType.FLAG },
      { lexeme: "-f", type: TokenType.FLAG },
    ]);
  });

  test("--flag=value splits into a FLAG and an inline STRING at the first '='", () => {
    expect(tokenize(["--name=world"])).toEqual([
      { lexeme: "--name", type: TokenType.FLAG },
      { lexeme: "world", type: TokenType.STRING, inline: true },
    ]);
    // only the first '=' is a separator; later ones are part of the value
    expect(tokenize(["--a=b=c"])).toEqual([
      { lexeme: "--a", type: TokenType.FLAG },
      { lexeme: "b=c", type: TokenType.STRING, inline: true },
    ]);
  });

  test("--flag= produces an empty inline STRING value", () => {
    expect(tokenize(["--flag="])).toEqual([
      { lexeme: "--flag", type: TokenType.FLAG },
      { lexeme: "", type: TokenType.STRING, inline: true },
    ]);
  });

  test("'--' is dropped and ends flag parsing", () => {
    expect(tokenize(["--", "-5", "--y"])).toEqual([
      { lexeme: "-5", type: TokenType.STRING },
      { lexeme: "--y", type: TokenType.STRING },
    ]);
  });

  test("negative numbers are STRING tokens, not flags", () => {
    expect(tokenize(["-5", "-2.5"])).toEqual([
      { lexeme: "-5", type: TokenType.STRING },
      { lexeme: "-2.5", type: TokenType.STRING },
    ]);
  });

  test("inputs are trimmed", () => {
    expect(tokenize(["  hello  "])).toEqual([{ lexeme: "hello", type: TokenType.STRING }]);
  });

  test("empty and whitespace-only inputs produce no tokens", () => {
    expect(tokenize(["", "   ", "\t"])).toEqual([]);
  });

  test("mixed sequence keeps order", () => {
    expect(tokenize(["a", "--b", "c"])).toEqual([
      { lexeme: "a", type: TokenType.STRING },
      { lexeme: "--b", type: TokenType.FLAG },
      { lexeme: "c", type: TokenType.STRING },
    ]);
  });
});

// ---------------------------------------------------------------------------
// create_command: shared fixture
// ---------------------------------------------------------------------------
const makeParser = () =>
  create_command({
    arguments: { name: "input", description: "the input file", type: "string" },
    options: {
      verbose: { aliases: ["v", "verbose"], description: "be verbose", type: "boolean" },
      file: { aliases: ["f", "file"], description: "output file", type: "string" },
      count: { aliases: ["c", "count"], description: "how many", type: "number" },
    },
  });

// ---------------------------------------------------------------------------
// create_command: positional arguments
// ---------------------------------------------------------------------------
describe("create_command: positional arguments", () => {
  test("collects string arguments in order", () => {
    const parse = create_command({ arguments: { name: "files", description: "", type: "string" } });
    expect(parse(["a", "b"]).args).toEqual(["a", "b"]);
  });

  test("empty-string arguments are filtered out", () => {
    const parse = create_command({ arguments: { name: "files", description: "", type: "string" } });
    expect(parse(["", "a", "", "b"]).args).toEqual(["a", "b"]);
  });

  test("parses number arguments", () => {
    const parse = create_command({ arguments: { name: "nums", description: "", type: "number" } });
    expect(parse(["1", "2.5"]).args).toEqual([1, 2.5]);
  });

  test("rejects non-numeric arguments when type is number", () => {
    const parse = create_command({ arguments: { name: "nums", description: "", type: "number" } });
    expect(() => parse(["abc"])).toThrow(/Expected a number but got abc/);
  });

  test("enforces min argument count", () => {
    const parse = create_command({ arguments: { name: "n", description: "", type: "string", min: 2 } });
    expect(() => parse(["a"])).toThrow(/at least 2 arguments but got 1/);
    expect(parse(["a", "b"]).args).toEqual(["a", "b"]);
  });

  test("enforces max argument count", () => {
    const parse = create_command({ arguments: { name: "n", description: "", type: "string", max: 1 } });
    expect(() => parse(["a", "b"])).toThrow(/at most 1 arguments but got 2/);
  });

  test("arguments without an explicit type default to string", () => {
    const parse = create_command({ arguments: { name: "n", description: "" } });
    expect(parse(["a", "42"]).args).toEqual(["a", "42"]);
  });
});

// ---------------------------------------------------------------------------
// create_command: options
// ---------------------------------------------------------------------------
describe("create_command: options", () => {
  test("parses '--flag value' pairs plus a positional argument", () => {
    const parse = makeParser();
    const r = parse(["--verbose", "--file", "out.txt", "--count", "3", "in.txt"]);
    expect(r).toEqual({ args: ["in.txt"], opts: { verbose: true, file: "out.txt", count: 3 } });
  });

  test("supports the '--flag=value' form", () => {
    const parse = makeParser();
    const r = parse(["--verbose=false", "--file=out.txt", "--count=3", "in.txt"]);
    expect(r).toEqual({ args: ["in.txt"], opts: { verbose: false, file: "out.txt", count: 3 } });
  });

  test("aliases work with one or two leading dashes", () => {
    const parse = makeParser();
    expect(parse(["-v", "-f", "out.txt", "-c", "1", "in.txt"]).opts).toEqual({
      verbose: true,
      file: "out.txt",
      count: 1,
    });
    expect(parse(["--v", "--f", "out.txt", "--c", "1", "in.txt"]).opts).toEqual({
      verbose: true,
      file: "out.txt",
      count: 1,
    });
  });

  test("an option's key is not an implicit alias; only declared aliases match", () => {
    const parse = create_command({
      options: { verbose: { aliases: ["v"], description: "", type: "boolean" } },
    });
    expect(() => parse(["--verbose"])).toThrow(/Unknown flag --verbose/);
    expect(parse(["-v"]).opts.verbose).toBe(true);
  });

  test("boolean flags accept explicit 0/1 values", () => {
    const parse = makeParser();
    expect(parse(["--verbose=0", "--file", "f", "--count", "1", "in.txt"]).opts.verbose).toBe(false);
    expect(parse(["--verbose=1", "--file", "f", "--count", "1", "in.txt"]).opts.verbose).toBe(true);
  });

  test("boolean flags reject invalid explicit values", () => {
    const parse = makeParser();
    expect(() => parse(["--verbose=maybe", "--file", "f", "--count", "1", "in.txt"])).toThrow(
      /expected a boolean value but got maybe/,
    );
  });

  test("a bare boolean flag does not swallow the next positional argument", () => {
    const parse = makeParser();
    const r = parse(["--verbose", "in.txt", "--file", "out.txt", "--count", "3"]);
    expect(r.opts.verbose).toBe(true);
    expect(r.args).toEqual(["in.txt"]);
  });

  test("options requiring a value throw when the value is missing", () => {
    const parse = makeParser();
    expect(() => parse(["--file"])).toThrow(/Option --file requires a value/);
    expect(() => parse(["--file", "--verbose"])).toThrow(/Option --file requires a value/);
    expect(() => parse(["--count"])).toThrow(/Option --count requires a value/);
  });

  test("'--flag=' provides an empty inline value without swallowing the next argument", () => {
    const parse = makeParser();
    const r = parse(["--verbose", "--file=", "--count", "1", "in.txt"]);
    expect(r.opts.file).toBe("");
    expect(r.args).toEqual(["in.txt"]);
  });

  test("number options reject non-numeric values", () => {
    const parse = makeParser();
    expect(() => parse(["--count", "abc", "--file", "f", "in.txt"])).toThrow(
      /Option --count expected a number but got abc/,
    );
  });

  test("number parsing rejects garbage like '12abc', '0x10' and ''", () => {
    const parseArgs = create_command({ arguments: { name: "n", description: "", type: "number" } });
    expect(() => parseArgs(["12abc"])).toThrow(/Expected a number but got 12abc/);

    const parseOpts = create_command({
      options: { count: { aliases: ["c"], description: "", type: "number" } },
    });
    expect(() => parseOpts(["-c=0x10"])).toThrow(/expected a number but got 0x10/);
    expect(() => parseOpts(["-c="])).toThrow();
  });

  test("string options keep numeric-looking values as strings", () => {
    const parse = makeParser();
    expect(parse(["--verbose", "--file", "42", "--count", "1", "in.txt"]).opts.file).toBe("42");
  });

  test("unknown flags throw and list the valid aliases", () => {
    const parse = makeParser();
    expect(() => parse(["--nope"])).toThrow(
      /Unknown flag --nope\. Valid options: --v, --verbose, --f, --file, --c, --count/,
    );
  });

  test("missing required options throw", () => {
    const parse = makeParser();
    expect(() => parse(["in.txt"])).toThrow(/Option --verbose is required\. Provide using -v, --verbose/);
  });

  test("a command with no arguments/options config ignores all tokens", () => {
    const parse = create_command({});
    expect(parse(["a", "--b"])).toEqual({ args: [], opts: {} });
  });
});

// ---------------------------------------------------------------------------
// create_command: option kinds (multi / optional / default / ranges)
// ---------------------------------------------------------------------------
describe("create_command: option kinds", () => {
  test("multi options collect an array of strings", () => {
    const parse = create_command({
      options: { tag: { aliases: ["t", "tag"], description: "", type: "string", multi: true } },
    });
    expect(parse(["--tag", "a", "--tag", "b"]).opts).toEqual({ tag: ["a", "b"] });
  });

  test("multi options collect an array of numbers", () => {
    const parse = create_command({
      options: { n: { aliases: ["n"], description: "", type: "number", multi: true } },
    });
    expect(parse(["--n", "1", "--n", "2"]).opts).toEqual({ n: [1, 2] });
  });

  test("optional options may be omitted", () => {
    const parse = create_command({
      options: { debug: { aliases: ["d", "debug"], description: "", type: "boolean", optional: true } },
    });
    expect(parse([]).opts.debug).toBeUndefined();
    expect(parse(["--debug"]).opts.debug).toBe(true);
  });

  test("an omitted optional multi option is undefined, matching its declared type", () => {
    const parse = create_command({
      options: { tag: { aliases: ["t"], description: "", type: "string", multi: true, optional: true } },
    });
    expect(parse([]).opts.tag).toBeUndefined();
    expect(parse(["--t", "a"]).opts.tag).toEqual(["a"]);
  });

  test("a multi option with a default resolves to an array", () => {
    const parse = create_command({
      options: { tag: { aliases: ["t"], description: "", type: "string", multi: true, default: "x" } },
    });
    expect(parse([]).opts.tag).toEqual(["x"]);
    expect(parse(["--t", "a", "--t", "b"]).opts.tag).toEqual(["a", "b"]);
  });

  test("defaults are applied when the option is omitted", () => {
    const parse = create_command({
      options: {
        name: { aliases: ["n"], description: "", type: "string", optional: true, default: "world" },
      },
    });
    expect(parse([]).opts.name).toBe("world");
  });

  test("provided values override defaults", () => {
    const parse = create_command({
      options: {
        name: { aliases: ["n"], description: "", type: "string", optional: true, default: "world" },
      },
    });
    expect(parse(["--n", "alice"]).opts.name).toBe("alice");
  });

  test("number options enforce min/max ranges", () => {
    const parse = create_command({
      options: { level: { aliases: ["l", "level"], description: "", type: "number", min: 1, max: 5 } },
    });
    expect(parse(["--level", "3"]).opts.level).toBe(3);
    expect(() => parse(["--level", "0"])).toThrow(/must be at least 1 but got 0/);
    expect(() => parse(["--level", "9"])).toThrow(/must be at most 5 but got 9/);
  });

  test("arguments max: 0 is enforced", () => {
    const parse = create_command({ arguments: { name: "n", description: "", type: "string", max: 0 } });
    expect(() => parse(["a"])).toThrow(/at most 0 arguments/);
    expect(parse([]).args).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// create_command: numbers
// ---------------------------------------------------------------------------
describe("create_command: numbers", () => {
  test("negative numbers work as positional arguments", () => {
    const parse = create_command({ arguments: { name: "nums", description: "", type: "number" } });
    expect(parse(["-5", "3"]).args).toEqual([-5, 3]);
  });

  test("negative numbers work as option values, with or without '='", () => {
    const parse = makeParser();
    expect(parse(["--verbose", "--count", "-5", "--file", "f", "in.txt"]).opts.count).toBe(-5);
    expect(parse(["--verbose", "--count=-5", "--file", "f", "in.txt"]).opts.count).toBe(-5);
  });

  test("'--' separates flags from positional arguments", () => {
    const parse = create_command({ arguments: { name: "rest", description: "", type: "string" } });
    const r = parse(["--", "-5", "--not-a-flag"]);
    expect(r.args).toEqual(["-5", "--not-a-flag"]);
  });
});

// ---------------------------------------------------------------------------
// create_command: numeric types (int / float / number)
// ---------------------------------------------------------------------------
describe("create_command: numeric types", () => {
  const makeNumericParser = () =>
    create_command({
      arguments: { name: "nums", description: "", type: "int" },
      options: {
        count: { aliases: ["c"], description: "", type: "int" },
        ratio: { aliases: ["r"], description: "", type: "float", optional: true },
        amount: { aliases: ["a"], description: "", type: "number", optional: true },
      },
    });

  test("int arguments accept whole numbers, including negatives and explicit signs", () => {
    const parse = makeNumericParser();
    expect(parse(["-c", "1", "-5", "3", "+7"]).args).toEqual([-5, 3, 7]);
  });

  test("int arguments reject floats and exponents", () => {
    const parse = makeNumericParser();
    expect(() => parse(["3.5"])).toThrow(/Expected an integer but got 3.5/);
    expect(() => parse(["1e3"])).toThrow(/Expected an integer but got 1e3/);
    expect(() => parse(["10.0"])).toThrow(/Expected an integer but got 10.0/);
  });

  test("int options accept whole numbers and reject anything else", () => {
    const parse = makeNumericParser();
    expect(parse(["-c", "5", "-r", "1.5", "-a", "2"]).opts.count).toBe(5);
    expect(() => parse(["-c", "5.5"])).toThrow(/Option -c expected an integer but got 5.5/);
    expect(() => parse(["-c=0x10"])).toThrow(/expected an integer but got 0x10/);
    expect(() => parse(["-c="])).toThrow(/expected an integer but got/);
  });

  test("float options accept integers, decimals and exponents", () => {
    const parse = makeNumericParser();
    expect(parse(["-c", "1", "-r", "2.5"]).opts.ratio).toBe(2.5);
    expect(parse(["-c", "1", "-r", "3"]).opts.ratio).toBe(3);
    expect(parse(["-c", "1", "-r=1e2"]).opts.ratio).toBe(100);
    expect(parse(["-c", "1", "-r", "-0.75"]).opts.ratio).toBe(-0.75);
  });

  test("float options reject non-numeric values", () => {
    const parse = makeNumericParser();
    expect(() => parse(["-c", "1", "-r", "abc"])).toThrow(/expected a float but got abc/);
    expect(() => parse(["-c", "1", "-r=12abc"])).toThrow(/expected a float but got 12abc/);
  });

  test("number options still accept both ints and floats", () => {
    const parse = makeNumericParser();
    expect(parse(["-c", "1", "-a", "42"]).opts.amount).toBe(42);
    expect(parse(["-c", "1", "-a", "4.25"]).opts.amount).toBe(4.25);
  });

  test("int is a subset of float: every int literal parses identically as float", () => {
    const parseIntOpt = create_command({ options: { n: { aliases: ["n"], description: "", type: "int" } } });
    const parseFloatOpt = create_command({ options: { n: { aliases: ["n"], description: "", type: "float" } } });
    for (const lexeme of ["0", "7", "-42", "+3", "007", "999999"]) {
      const asInt = parseIntOpt(["--n", lexeme]).opts.n;
      const asFloat = parseFloatOpt(["--n", lexeme]).opts.n;
      expect(asFloat).toBe(asInt);
      expect(Number.isInteger(asInt)).toBe(true); // int values never have a fractional part
    }
  });

  test("float additionally accepts fractional/exponent literals that int rejects", () => {
    const parse = create_command({
      options: {
        i: { aliases: ["i"], description: "", type: "int" },
        f: { aliases: ["f"], description: "", type: "float" },
      },
    });
    // int requires integer notation: no fractional point, no exponent
    expect(() => parse(["--i", "5.5"])).toThrow(/expected an integer but got 5.5/);
    expect(() => parse(["--i", "10.0"])).toThrow(/expected an integer but got 10.0/);
    expect(() => parse(["--i", "1e3"])).toThrow(/expected an integer but got 1e3/);
    // float accepts all of those, plus everything int accepts
    expect(parse(["--i", "1", "--f", "5.5"]).opts.f).toBe(5.5);
    expect(parse(["--i", "1", "--f", "10.0"]).opts.f).toBe(10);
    expect(parse(["--i", "1", "--f", "1e3"]).opts.f).toBe(1000);
  });

  test("min/max ranges apply to int and float options", () => {
    const parse = create_command({
      options: {
        level: { aliases: ["l"], description: "", type: "int", min: 1, max: 3 },
        rate: { aliases: ["r"], description: "", type: "float", min: 0.5 },
      },
    });
    expect(parse(["-l", "2", "-r", "0.75"]).opts).toEqual({ level: 2, rate: 0.75 });
    expect(() => parse(["-l", "4", "-r", "1"])).toThrow(/must be at most 3 but got 4/);
    expect(() => parse(["-l", "2", "-r", "0.1"])).toThrow(/must be at least 0.5 but got 0.1/);
  });

  test("multi int and multi float options collect typed arrays", () => {
    const parse = create_command({
      options: {
        ns: { aliases: ["n"], description: "", type: "int", multi: true },
        xs: { aliases: ["x"], description: "", type: "float", multi: true },
      },
    });
    expect(parse(["--n", "1", "--n", "2", "--x", "1.5", "--x", "2.5"]).opts).toEqual({
      ns: [1, 2],
      xs: [1.5, 2.5],
    });
  });
});

// ---------------------------------------------------------------------------
// create_command: extend
// ---------------------------------------------------------------------------
describe("create_command: extend", () => {
  const base = create_command({
    arguments: { name: "input", description: "", type: "string" },
    options: { file: { aliases: ["f", "file"], description: "", type: "string", optional: true } },
  });

  test("child options are merged in and usable", () => {
    const extended = base.extend({
      options: { verbose: { aliases: ["v", "verbose"], description: "", type: "boolean", optional: true } },
    });
    const r = extended(["in.txt", "--v", "--f", "out.txt"]);
    expect(r).toEqual({ args: ["in.txt"], opts: { file: "out.txt", verbose: true } });
  });

  test("parent options still work after extending", () => {
    const extended = base.extend({
      options: { verbose: { aliases: ["v", "verbose"], description: "", type: "boolean", optional: true } },
    });
    expect(extended(["--f", "x"]).opts.file).toBe("x");
  });

  test("child definitions override parent definitions with the same key", () => {
    const extended = base.extend({
      options: { file: { aliases: ["f", "file"], description: "", type: "number", optional: true } },
    });
    expect(extended(["--f", "42"]).opts.file).toBe(42);
  });

  test("arguments survive extending", () => {
    const extended = base.extend({
      options: { verbose: { aliases: ["v", "verbose"], description: "", type: "boolean", optional: true } },
    });
    expect(extended(["a", "b", "--f", "x"]).args).toEqual(["a", "b"]);
  });
});

// ---------------------------------------------------------------------------
// create_command: buildHelp
// ---------------------------------------------------------------------------
describe("create_command: buildHelp", () => {
  test("renders usage, arguments and aligned options with notes", () => {
    const parse = create_command({
      arguments: { name: "target", description: "the entry point to build", type: "string" },
      options: {
        output: {
          aliases: ["o", "output"],
          description: "where to write artifacts",
          type: "string",
          default: "dist",
        },
        jobs: { aliases: ["j", "jobs"], description: "parallel jobs", type: "int", min: 1, max: 64, default: 4 },
        verbose: { aliases: ["v"], description: "print detailed logs", type: "boolean", optional: true },
        define: { aliases: ["D"], description: "define a constant", type: "string", multi: true, optional: true },
      },
    });
    expect(parse.buildHelp("scinimist-build")).toMatchInlineSnapshot(`
      "Usage: scinimist-build [options] <target>

      Arguments:
        target  the entry point to build

      Options:
        -o, --output <string>  where to write artifacts (default: "dist")
        -j, --jobs <int>       parallel jobs (1-64, default: 4)
        -v                     print detailed logs (optional)
        -D <string>...         define a constant (optional, repeatable)"
    `);
  });

  test("a command with no config has a bare usage line", () => {
    const parse = create_command({});
    expect(parse.buildHelp()).toBe("Usage: command");
  });

  test("defaults the program name to 'command'", () => {
    const parse = create_command({ options: { v: { aliases: ["v"], description: "", type: "boolean" } } });
    expect(parse.buildHelp().startsWith("Usage: command [options]")).toBe(true);
  });

  test("argument min/max render as a range note; usage omits [options] without options", () => {
    const parse = create_command({
      arguments: { name: "files", description: "inputs", type: "string", min: 1, max: 3 },
    });
    const help = parse.buildHelp("tool");
    expect(help).toContain("Usage: tool <files>");
    expect(help).toContain("files (1-3)  inputs");
  });

  test("min/max are not advertised for non-numeric types", () => {
    const parse = create_command({
      options: { name: { aliases: ["n"], description: "a name", type: "string", min: 1 } },
    });
    const help = parse.buildHelp();
    expect(help).toContain("-n <string>  a name");
    expect(help).not.toContain(">= 1");
  });

  test("float and multi placeholders", () => {
    const parse = create_command({
      options: {
        rate: { aliases: ["r"], description: "rate", type: "float", optional: true },
        xs: { aliases: ["x"], description: "values", type: "float", multi: true },
      },
    });
    const help = parse.buildHelp();
    expect(help).toContain("-r <float>");
    expect(help).toContain("-x <float>...");
    expect(help).toContain("optional");
    expect(help).toContain("repeatable");
  });

  test("extended parsers render the merged option set", () => {
    const base = create_command({
      options: { file: { aliases: ["f", "file"], description: "output file", type: "string" } },
    });
    const extended = base.extend({
      options: { verbose: { aliases: ["v", "verbose"], description: "be verbose", type: "boolean" } },
    });
    const help = extended.buildHelp("deploy");
    expect(help).toContain("Usage: deploy [options]");
    expect(help).toContain("-f, --file <string>");
    expect(help).toContain("-v, --verbose");
  });
});

// ---------------------------------------------------------------------------
// ParseError
// ---------------------------------------------------------------------------
describe("ParseError", () => {
  const codeOf = (fn: () => unknown): ParseErrorCode | undefined => {
    try {
      fn();
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect(e).toBeInstanceOf(Error);
      return (e as ParseError).code;
    }
    return undefined;
  };

  test("every parse failure carries a stable code", () => {
    const parse = makeParser();
    expect(codeOf(() => parse(["--nope"]))).toBe("UNKNOWN_FLAG");
    expect(codeOf(() => parse(["--file"]))).toBe("MISSING_VALUE");
    expect(codeOf(() => parse(["--file", "--verbose", "in.txt", "--count", "1"]))).toBe("MISSING_VALUE");
    expect(codeOf(() => parse(["--verbose=maybe", "--file", "f", "--count", "1", "in.txt"]))).toBe("INVALID_BOOLEAN");
    expect(codeOf(() => parse(["--count", "abc", "--file", "f", "in.txt"]))).toBe("TYPE_MISMATCH");
    expect(codeOf(() => parse(["in.txt"]))).toBe("REQUIRED");
  });

  test("argument type and count failures are TYPE_MISMATCH / ARG_COUNT", () => {
    const parseArgs = create_command({ arguments: { name: "nums", description: "", type: "number" } });
    expect(codeOf(() => parseArgs(["abc"]))).toBe("TYPE_MISMATCH");

    const parseCount = create_command({ arguments: { name: "n", description: "", type: "string", min: 2 } });
    expect(codeOf(() => parseCount(["a"]))).toBe("ARG_COUNT");
  });

  test("range violations are RANGE errors carrying the option key", () => {
    const parse = create_command({
      options: { level: { aliases: ["l", "level"], description: "", type: "int", min: 1, max: 3 } },
    });
    try {
      parse(["-l", "0"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect((e as ParseError).code).toBe("RANGE");
      expect((e as ParseError).optionKey).toBe("level");
    }
  });

  test("flag and option details are attached where they apply", () => {
    const parse = makeParser();
    try {
      parse(["--nope"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect((e as ParseError).flag).toBe("--nope");
      expect((e as ParseError).validFlags).toEqual(["-v", "--verbose", "-f", "--file", "-c", "--count"]);
    }
    try {
      parse(["--file"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect((e as ParseError).flag).toBe("--file");
    }
    try {
      parse(["in.txt"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect((e as ParseError).optionKey).toBe("verbose");
    }
  });
});

// ---------------------------------------------------------------------------
// create_command: built-in help
// ---------------------------------------------------------------------------
describe("create_command: help", () => {
  const makeHelpParser = () =>
    create_command({
      arguments: { name: "input", description: "the input file", type: "string" },
      options: {
        verbose: { aliases: ["v", "verbose"], description: "be verbose", type: "boolean" },
        file: { aliases: ["f", "file"], description: "output file", type: "string" },
      },
      help: true,
    });

  test("-h throws ParseError(HELP_REQUESTED) whose message is the help text", () => {
    const parse = makeHelpParser();
    try {
      parse(["-h"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect((e as ParseError).code).toBe("HELP_REQUESTED");
      expect((e as Error).message).toContain("Usage: command [options] <input>");
      expect((e as Error).message).toContain("-h, --help");
    }
  });

  test("--help and inline values also request help", () => {
    const parse = makeHelpParser();
    expect(() => parse(["--help"])).toThrow(/Usage: command/);
    expect(() => parse(["--help=true"])).toThrow(/Usage: command/);
  });

  test("help short-circuits before unknown-flag, missing-value and required errors", () => {
    const parse = makeHelpParser();
    expect(() => parse(["--nope", "-h"])).toThrow(/Usage: command/);
    expect(() => parse(["--file", "-h"])).toThrow(/Usage: command/);
    expect(() => parse(["-h"])).toThrow(/Usage: command/);
  });

  test("after '--' the help flags are positional again", () => {
    const parse = makeHelpParser();
    expect(() => parse(["--", "-h"])).toThrow(/Option --verbose is required/);
  });

  test("custom help aliases replace the defaults", () => {
    const parse = create_command({
      options: { verbose: { aliases: ["v"], description: "", type: "boolean", optional: true } },
      help: { aliases: ["usage"] },
    });
    expect(() => parse(["--usage"])).toThrow(/Usage: command/);
    expect(() => parse(["-h"])).toThrow(/Unknown flag -h/);
  });

  test("programName from the help config is used in the usage line", () => {
    const parse = create_command({ help: { programName: "mytool" } });
    expect(() => parse(["-h"])).toThrow(/Usage: mytool \[options\]/);
  });

  test("a help flag colliding with an option alias fails at create time", () => {
    expect(() =>
      create_command({
        options: { verbose: { aliases: ["h"], description: "", type: "boolean" } },
        help: true,
      }),
    ).toThrow(/collides/);
    // dashes are normalized: "-h" collides with alias "h" just the same
    expect(() =>
      create_command({
        options: { verbose: { aliases: ["h"], description: "", type: "boolean" } },
        help: { aliases: ["-h"] },
      }),
    ).toThrow(/collides/);
    // non-colliding aliases are fine
    expect(() =>
      create_command({
        options: { verbose: { aliases: ["h"], description: "", type: "boolean" } },
        help: { aliases: ["usage"] },
      }),
    ).not.toThrow();
  });

  test("buildHelp lists the help flags and counts them as options", () => {
    const parse = create_command({ help: true });
    const help = parse.buildHelp("tool");
    expect(help).toContain("Usage: tool [options]");
    expect(help).toMatch(/-h, --help\s+show usage information/);
  });

  test("help flags align with the declared options", () => {
    const parse = create_command({
      options: { define: { aliases: ["D"], description: "define a constant", type: "string", multi: true } },
      help: true,
    });
    const help = parse.buildHelp();
    expect(help).toContain("Usage: command [options]");
    expect(help).toContain("-D <string>...  define a constant (repeatable)");
    expect(help).toMatch(/-h, --help {6}show usage information/);
  });
});

// ---------------------------------------------------------------------------
// create_command: positional arguments (array form)
// ---------------------------------------------------------------------------
describe("create_command: positional arguments (array form)", () => {
  const makeCpParser = () =>
    create_command({
      arguments: [
        { name: "src", description: "the source file", type: "string" },
        { name: "dst", description: "destinations", type: "int", variadic: true },
      ],
      options: { force: { aliases: ["f", "force"], description: "overwrite", type: "boolean", optional: true } },
    });

  test("each position uses its own declared type", () => {
    const parse = makeCpParser();
    expect(parse(["in.txt", "1", "2"]).args).toEqual(["in.txt", 1, 2]);
  });

  test("a variadic last position accepts 0, 1 or many values", () => {
    const parse = makeCpParser();
    expect(parse(["in.txt"]).args).toEqual(["in.txt"]);
    expect(parse(["in.txt", "7"]).args).toEqual(["in.txt", 7]);
  });

  test("missing a required position throws ARG_COUNT", () => {
    const parse = create_command({
      arguments: [
        { name: "src", description: "" },
        { name: "dst", description: "" },
      ],
    });
    try {
      parse(["a"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect((e as ParseError).code).toBe("ARG_COUNT");
    }
    expect(parse(["a", "b"]).args).toEqual(["a", "b"]);
  });

  test("too many values without a variadic position throws ARG_COUNT", () => {
    const parse = create_command({
      arguments: [
        { name: "src", description: "" },
        { name: "dst", description: "" },
      ],
    });
    expect(() => parse(["a", "b", "c"])).toThrow(/at most 2 arguments but got 3/);
  });

  test("count errors are reported before type errors", () => {
    const parse = create_command({
      arguments: [
        { name: "a", description: "", type: "int" },
        { name: "b", description: "", type: "int" },
      ],
    });
    // one bad value but also a missing position: the count error wins
    expect(() => parse(["x"])).toThrow(/at least 2 arguments but got 1/);
  });

  test("type errors name the offending position", () => {
    const parse = makeCpParser();
    expect(() => parse(["in.txt", "x"])).toThrow(/Expected an integer for dst but got x/);
    try {
      parse(["in.txt", "x"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect((e as ParseError).code).toBe("TYPE_MISMATCH");
    }
  });

  test("string-typed positions keep numeric-looking values as strings", () => {
    const parse = makeCpParser();
    expect(parse(["42", "1"]).args).toEqual(["42", 1]);
  });

  test("variadic positions on a non-last position fail at create time", () => {
    expect(() =>
      create_command({
        arguments: [
          { name: "a", description: "", variadic: true },
          { name: "b", description: "" },
        ],
      }),
    ).toThrow(/variadic but is not the last position/);
  });

  test("an empty positions array accepts nothing", () => {
    const parse = create_command({ arguments: [] });
    expect(parse([]).args).toEqual([]);
    expect(() => parse(["a"])).toThrow(/at most 0 arguments but got 1/);
  });

  test("options still parse alongside positions", () => {
    const parse = makeCpParser();
    expect(parse(["-f", "in.txt", "3"])).toEqual({ args: ["in.txt", 3], opts: { force: true } });
  });

  test("buildHelp renders each position with its type and variadic marker", () => {
    const parse = makeCpParser();
    const help = parse.buildHelp("cp");
    expect(help).toContain("Usage: cp [options] <src> <dst>...");
    expect(help).toContain("src <string>  the source file");
    expect(help).toContain("dst <int>...  destinations (variadic)");
  });
});

// ---------------------------------------------------------------------------
// type-level inference
// ---------------------------------------------------------------------------
describe("type-level inference", () => {
  test("option results are inferred from the declared config", () => {
    const r = makeParser()(["--verbose", "--file", "f", "--count", "1", "in.txt"]);
    expectTypeOf(r.args).toEqualTypeOf<string[]>();
    expectTypeOf(r.opts.verbose).toEqualTypeOf<boolean>();
    expectTypeOf(r.opts.file).toEqualTypeOf<string>();
    expectTypeOf(r.opts.count).toEqualTypeOf<number>();
  });

  test("multi and optional modifiers narrow the inferred types", () => {
    const parse = create_command({
      options: {
        tag: { aliases: ["t"], description: "", type: "string", multi: true },
        debug: { aliases: ["d"], description: "", type: "boolean", optional: true },
        ratio: { aliases: ["r"], description: "", type: "float", optional: true },
      },
    });
    const r = parse(["--t", "x"]);
    expectTypeOf(r.opts.tag).toEqualTypeOf<string[]>();
    expectTypeOf(r.opts.debug).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(r.opts.ratio).toEqualTypeOf<number | undefined>();
  });

  test("array-form arguments infer a tuple with a rest element", () => {
    const parse = create_command({
      arguments: [
        { name: "src", description: "" },
        { name: "dst", description: "", type: "int", variadic: true },
      ],
    });
    expectTypeOf(parse(["in.txt"]).args).toEqualTypeOf<[string, ...number[]]>();
  });

  test("fixed array-form arguments infer a fixed tuple", () => {
    const parse = create_command({
      arguments: [
        { name: "src", description: "", type: "string" },
        { name: "dst", description: "", type: "float" },
      ],
    });
    expectTypeOf(parse(["a", "1.5"]).args).toEqualTypeOf<[string, number]>();
  });

  test("legacy arguments infer a flat array of the base type", () => {
    const parse = create_command({ arguments: { name: "nums", description: "", type: "int" } });
    expectTypeOf(parse([]).args).toEqualTypeOf<number[]>();
  });

  test("extending merges option types", () => {
    const base = create_command({ options: { file: { aliases: ["f"], description: "", type: "string" } } });
    const extended = base.extend({
      options: { verbose: { aliases: ["v"], description: "", type: "boolean", optional: true } },
    });
    const r = extended(["--f", "out.txt"]);
    expectTypeOf(r.opts.file).toEqualTypeOf<string>();
    expectTypeOf(r.opts.verbose).toEqualTypeOf<boolean | undefined>();
  });
});

// ---------------------------------------------------------------------------
// create_command: choices (enum-like values via an array `type`)
// ---------------------------------------------------------------------------
describe("create_command: choices", () => {
  test("options accept only declared choices", () => {
    const parse = create_command({
      options: { format: { aliases: ["f", "format"], description: "", type: ["json", "xml"] } },
    });
    expect(parse(["--format", "json"]).opts.format).toBe("json");
    expect(() => parse(["--format", "yaml"])).toThrow(/expected one of json, xml but got yaml/);
    // the inline form works too
    expect(parse(["--format=xml"]).opts.format).toBe("xml");
    // an empty inline value is not a choice
    expect(() => parse(["--format="])).toThrow(/expected one of json, xml but got/);
  });

  test("choices errors are TYPE_MISMATCH with the flag detail", () => {
    const parse = create_command({
      options: { format: { aliases: ["f"], description: "", type: ["json", "xml"] } },
    });
    try {
      parse(["-f", "yaml"]);
      expect.unreachable("expected a throw");
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect((e as ParseError).code).toBe("TYPE_MISMATCH");
      expect((e as ParseError).flag).toBe("-f");
    }
  });

  test("numeric choices keep their declared type and match exactly", () => {
    const parse = create_command({
      options: { level: { aliases: ["l"], description: "", type: [1, 2, 3] } },
    });
    expect(parse(["-l", "2"]).opts.level).toBe(2);
    expect(() => parse(["-l", "4"])).toThrow(/expected one of 1, 2, 3 but got 4/);
    // matching is strict: "+2" is not "2"
    expect(() => parse(["-l", "+2"])).toThrow(/expected one of 1, 2, 3/);
  });

  test("choices compose with multi", () => {
    const parse = create_command({
      options: { fmt: { aliases: ["f"], description: "", type: ["json", "xml"], multi: true } },
    });
    expect(parse(["-f", "json", "-f", "xml"]).opts.fmt).toEqual(["json", "xml"]);
    expect(() => parse(["-f", "json", "-f", "yaml"])).toThrow(/expected one of json, xml but got yaml/);
  });

  test("choices compose with optional and defaults", () => {
    const parse = create_command({
      options: { mode: { aliases: ["m"], description: "", type: ["a", "b"], optional: true, default: "b" } },
    });
    expect(parse([]).opts.mode).toBe("b");
    expect(parse(["-m", "a"]).opts.mode).toBe("a");
  });

  test("an empty choices array fails at create time", () => {
    expect(() => create_command({ options: { x: { aliases: ["x"], description: "", type: [] } } })).toThrow(
      /empty choices/,
    );
  });

  test("a default outside the choices fails at create time", () => {
    expect(() =>
      create_command({ options: { mode: { aliases: ["m"], description: "", type: ["a", "b"], default: "c" } } }),
    ).toThrow(/not one of the choices a, b/);
    // numeric defaults compare by value
    expect(() =>
      create_command({ options: { level: { aliases: ["l"], description: "", type: [1, 2], default: 5 } } }),
    ).toThrow(/not one of the choices/);
  });

  test("help renders choices as a joined union placeholder", () => {
    const parse = create_command({
      options: {
        format: { aliases: ["f", "format"], description: "output format", type: ["json", "xml"] },
        fmts: { aliases: ["F"], description: "formats", type: ["json", "xml"], multi: true, optional: true },
      },
    });
    const help = parse.buildHelp();
    expect(help).toContain("-f, --format <json|xml>");
    expect(help).toContain("-F <json|xml>...");
  });
});

// ---------------------------------------------------------------------------
// create_command: choices on positional arguments
// ---------------------------------------------------------------------------
describe("create_command: choices on positional arguments", () => {
  test("the legacy argument form validates against choices", () => {
    const parse = create_command({ arguments: { name: "format", description: "", type: ["json", "xml"] } });
    expect(parse(["json"]).args).toEqual(["json"]);
    expect(() => parse(["yaml"])).toThrow(/Expected one of json, xml but got yaml/);
  });

  test("array positions validate against their own choices", () => {
    const parse = create_command({
      arguments: [
        { name: "mode", description: "", type: ["fast", "slow"] },
        { name: "count", description: "", type: [1, 2, 3], variadic: true },
      ],
    });
    expect(parse(["fast", "1", "2"]).args).toEqual(["fast", 1, 2]);
    expect(() => parse(["zoom", "1"])).toThrow(/Expected one of fast, slow for mode but got zoom/);
    expect(() => parse(["fast", "9"])).toThrow(/Expected one of 1, 2, 3 for count but got 9/);
  });

  test("count errors still win over choice errors", () => {
    const parse = create_command({
      arguments: [
        { name: "mode", description: "", type: ["fast", "slow"] },
        { name: "count", description: "", type: [1, 2, 3], variadic: true },
      ],
    });
    // no values at all: the missing mode is reported before any choice check
    expect(() => parse([])).toThrow(/at least 1 arguments but got 0/);
  });

  test("empty choices on arguments fail at create time", () => {
    expect(() => create_command({ arguments: { name: "x", description: "", type: [] } })).toThrow(/empty choices/);
    expect(() => create_command({ arguments: [{ name: "x", description: "", type: [] }] })).toThrow(/empty choices/);
  });

  test("help renders position choices as a joined union", () => {
    const parse = create_command({
      arguments: [{ name: "mode", description: "how to run", type: ["fast", "slow"] }],
    });
    const help = parse.buildHelp("run");
    expect(help).toContain("Usage: run <mode>");
    expect(help).toContain("mode <fast|slow>  how to run");
  });
});

// ---------------------------------------------------------------------------
// type-level inference: choices
// ---------------------------------------------------------------------------
describe("type-level inference: choices", () => {
  test("a choices option infers the union of its literals", () => {
    const parse = create_command({
      options: {
        format: { aliases: ["f"], description: "", type: ["json", "xml"] },
        fmts: { aliases: ["F"], description: "", type: ["json", "xml"], multi: true },
        maybe: { aliases: ["m"], description: "", type: ["a", "b"], optional: true },
        level: { aliases: ["l"], description: "", type: [1, 2, 3] },
      },
    });
    const r = parse(["-f", "json", "-F", "xml", "-m", "a", "-l", "1"]);
    expectTypeOf(r.opts.format).toEqualTypeOf<"json" | "xml">();
    expectTypeOf(r.opts.fmts).toEqualTypeOf<("json" | "xml")[]>();
    expectTypeOf(r.opts.maybe).toEqualTypeOf<"a" | "b" | undefined>();
    expectTypeOf(r.opts.level).toEqualTypeOf<1 | 2 | 3>();
  });

  test("choices arguments infer union arrays and tuples", () => {
    const legacy = create_command({ arguments: { name: "format", description: "", type: ["json", "xml"] } });
    expectTypeOf(legacy([]).args).toEqualTypeOf<("json" | "xml")[]>();

    const positions = create_command({
      arguments: [
        { name: "mode", description: "", type: ["fast", "slow"] },
        { name: "count", description: "", type: [1, 2, 3], variadic: true },
      ],
    });
    expectTypeOf(positions(["fast", "1"]).args).toEqualTypeOf<[("fast" | "slow"), ...(1 | 2 | 3)[]]>();
  });
});