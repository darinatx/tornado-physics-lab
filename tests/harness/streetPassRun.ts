/** One pass from the command line: its options as JSON, its result as the last line (tests/harness/streetPass.ts). */
import { streetPass, townCost } from "./streetPass";
import { townCostOf } from "./townCost";
import { townPass } from "./townPass";

const o = JSON.parse(process.argv[2]!);
console.log("\n" + JSON.stringify(o === "cost" ? await townCost() : o.cost ? await townCostOf(o) : o.town ? await townPass(o) : await streetPass(o)));
process.exit(0);
