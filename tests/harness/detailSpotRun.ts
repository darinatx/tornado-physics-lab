/** One detail spot from the command line: its run as JSON, its result as the last line (tests/harness/detailSpot.ts). */
import { detailSpot } from "./detailSpot";

console.log("\n" + JSON.stringify(await detailSpot(JSON.parse(process.argv[2]!))));
process.exit(0);
