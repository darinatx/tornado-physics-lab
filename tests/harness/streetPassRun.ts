/** One pass from the command line: its options as JSON, its result as the last line (tests/harness/streetPass.ts). */
import { farmPass } from "./farmPass";
import { streetPass, townCost } from "./streetPass";
import { townCostOf } from "./townCost";
import { townPass } from "./townPass";

const o = JSON.parse(process.argv[2]!);
const result = o === "cost" ? await townCost() : o.cost ? await townCostOf(o) : o.farms ? await farmPass(o) : o.town ? await townPass(o) : await streetPass(o);
// (Ending at once would cut off what is longer than a pipe holds, 64 kB.)
process.stdout.write("\n" + JSON.stringify(result) + "\n", () => process.exit(0));
