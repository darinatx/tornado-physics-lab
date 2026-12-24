/** One pass from the command line: its options as JSON, its result as the last line (tests/harness/streetPass.ts). */
import { streetPass, townCost } from "./streetPass";

const o = JSON.parse(process.argv[2]!);
console.log("\n" + JSON.stringify(o === "cost" ? await townCost() : await streetPass(o)));
process.exit(0);
