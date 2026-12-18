import { create_command, ParseError } from "../src/index";

const parseBuild = create_command({
  arguments: {
    name: "target",
    description: "the entry point to build",
    type: "string",
  },
  options: {
    output: {
      aliases: ["output", "o"],
      description: "where to write build artifacts",
      type: "string",
      default: "dist",
    },
    jobs: {
      aliases: ["jobs", "j"],
      description: "how many parallel jobs to run",
      type: "int",
      min: 1,
      max: 64,
      default: 4,
    },
    verbose: {
      aliases: ["verbose", "v"],
      description: "print detailed logs",
      type: "boolean",
      optional: true,
    },
    define: {
      aliases: ["D"],
      description: "define a global constant, repeatable",
      type: "string",
      multi: true,
      optional: true,
    },
    optimize: {
      aliases: ["O"],
      description: "optimization level (0-3)",
      type: "number",
      optional: true,
      min: 0,
      max: 3,
    },
    timeout: {
      aliases: ["timeout"],
      description: "per-step timeout in seconds, fractions allowed",
      type: "float",
      optional: true,
      min: 0,
    },
    format: {
      aliases: ["format"],
      description: "output format",
      // a choices array behaves like an enum: only these values are accepted,
      // and opts.format infers as "json" | "yaml"
      type: ["json", "yaml"],
      default: "json",
    },
  },
  // built-in -h/--help: a help flag throws ParseError(HELP_REQUESTED)
  // carrying the full help text, before any other validation runs
  help: { programName: "scinimist-build" },
});

// ---------------------------------------------------------------------------
// 2. main() parses a mock process.argv
// ---------------------------------------------------------------------------
function main() {
  // Node hands real scripts [execPath, scriptPath, ...userArgs]
  const argv = [
    process.execPath,
    "/usr/local/bin/scinimist-build",
    // --- everything below is what the user typed ---
    "--verbose",
    "--jobs=16",
    "--timeout=2.5",
    "-o",
    "build/",
    "-D",
    "NODE_ENV=development",
    "-D",
    "LOG_LEVEL=debug",
    "src/main.ts",
    "--",
    "--force",
    "-3",
  ];

  // like any CLI, drop argv[0] (the node executable) and argv[1] (script path)
  const userArgs = argv.slice(2);
  console.log("$ scinimist-build", userArgs.join(" "));

  try {
    const { args, opts } = parseBuild(userArgs);

    console.log("\nparsed result:");
    console.log("  args:    ", args); // everything after "--" stays positional
    console.log("  target:  ", args[0]);
    console.log("  output:  ", opts.output); // -o build/   -> "build/"
    console.log("  jobs:    ", opts.jobs); // --jobs=16 -> 16 (int)
    console.log("  timeout: ", opts.timeout); // --timeout=2.5 -> 2.5 (float)
    console.log("  verbose: ", opts.verbose); // bare flag    -> true
    console.log("  define:  ", opts.define); // repeated -D  -> ["NODE_ENV=development", "LOG_LEVEL=debug"]
    console.log("  optimize:", opts.optimize); // optional, omitted -> undefined
    console.log("  format: ", opts.format); // omitted      -> "json" (default, one of "json" | "yaml")
  } catch (error) {
    // ParseError carries a machine-readable code alongside the message
    if (error instanceof ParseError) console.error(`\nparse error [${error.code}]:`, error.message);
    else console.error("\nparse error:", (error as Error).message);
    process.exitCode = 1;
    return;
  }

  // ---------------------------------------------------------------------------
  // 3. Invalid input throws ordinary Errors, so CLIs can catch and report them
  // ---------------------------------------------------------------------------
  try {
    parseBuild(["--jobs=999", "src/main.ts"]);
  } catch (error) {
    console.log("\ncaught expected error:", (error as Error).message);
  }

  // int options reject fractional values, while float options accept them
  try {
    parseBuild(["--jobs=2.5", "src/main.ts"]);
  } catch (error) {
    console.log("caught expected error:", (error as Error).message);
  }

  // choices options reject values outside the declared set
  try {
    parseBuild(["--format=xml", "src/main.ts"]);
  } catch (error) {
    console.log("caught expected error:", (error as Error).message);
  }

  // ---------------------------------------------------------------------------
  // 4. extend() layers extra options onto an existing command
  // ---------------------------------------------------------------------------
  const parseDeploy = parseBuild.extend({
    options: {
      dryRun: {
        aliases: ["n", "dry-run"],
        description: "print the plan instead of deploying",
        type: "boolean",
        optional: true,
      },
      registry: {
        aliases: ["r"],
        description: "registry to deploy to",
        type: "string",
        optional: true,
        default: "https://registry.npmjs.org",
      },
    },
  });

  const deploy = parseDeploy(["src/main.ts", "-n"]);
  console.log("\nextended command (deploy):");
  console.log("  dry-run: ", deploy.opts.dryRun); // -n matches the alias
  console.log("  registry:", deploy.opts.registry); // child default
  console.log("  jobs:    ", deploy.opts.jobs); // parent default carries over

  // ---------------------------------------------------------------------------
  // 5. buildHelp() renders a usage screen for any parser (extended ones too)
  // ---------------------------------------------------------------------------
  console.log("\n" + parseDeploy.buildHelp("scinimist-deploy"));

  // ---------------------------------------------------------------------------
  // 6. built-in help: -h/--help throw ParseError(HELP_REQUESTED) with the help text,
  //    so a CLI can print it and exit 0 without hand-rolling a help flag
  // ---------------------------------------------------------------------------
  try {
    parseBuild(["--help"]);
  } catch (error) {
    if (error instanceof ParseError && error.code === "HELP_REQUESTED") {
      console.log("\nhelp requested via -h:");
      console.log(error.message);
    }
  }

  // ---------------------------------------------------------------------------
  // 7. arguments as an ordered list: each position has its own type, and the
  //    last position can be variadic to consume the remaining values
  // ---------------------------------------------------------------------------
  const parseCp = create_command({
    arguments: [
      { name: "src", description: "the file to copy", type: "string" },
      { name: "dests", description: "where to copy it to", type: "string", variadic: true },
    ],
    options: {
      force: { aliases: ["f", "force"], description: "overwrite existing files", type: "boolean", optional: true },
    },
  });

  const cp = parseCp(["-f", "notes.txt", "backup/", "archive/notes.txt"]);
  console.log("\nmulti-positional command (cp):");
  console.log("  src:   ", cp.args[0]); // "notes.txt" (string)
  console.log("  dests: ", cp.args.slice(1)); // ["backup/", "archive/notes.txt"] (variadic rest)
  console.log("  force: ", cp.opts.force); // -f -> true

  console.log("\n" + parseCp.buildHelp("scinimist-cp"));
}

main();
