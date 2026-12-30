import { blockMedians } from "./src/sim/blockCalibration";
for (const seed of [2024, 11, 12]) console.log(seed, blockMedians("barn", 600, seed, "standard", undefined, 2).map((x) => x.toFixed(1)).join(" "));
