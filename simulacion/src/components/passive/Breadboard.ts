import { ElectronicComponent } from "../../core/ElectronicComponent.ts";
import { Terminal } from "../../core/Terminal.ts";

export const BREADBOARD_ROWS = 30;
export const LONG_BREADBOARD_COLUMNS = 60;
export const MAX_BREADBOARD_COLUMNS = 128;
export const BREADBOARD_GROUPS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] as const;
export const BREADBOARD_RAILS = ["top+", "top-", "bottom+", "bottom-"] as const;

export type BreadboardRail = typeof BREADBOARD_RAILS[number];
export type BreadboardOptions = { columns: number; railSplitAfter?: number; continuousRails?: BreadboardRail[] };

const columnsOf = (row: string, count: number, start = 0) =>
    Array.from({ length: count }, (_, column) => `${row}${start + column + 1}`);
const terminalIds = (columns: number) =>
    [...BREADBOARD_GROUPS, ...BREADBOARD_RAILS].flatMap(row => columnsOf(row, columns));
export const breadboardTerminalIds = terminalIds(BREADBOARD_ROWS);

const HALVES = [BREADBOARD_GROUPS.slice(0, 5), BREADBOARD_GROUPS.slice(5)];

export class Breadboard extends ElectronicComponent {
    readonly type = "breadboard";
    private readonly options?: BreadboardOptions;

    constructor(id: string, options?: BreadboardOptions) {
        const ids = options ? terminalIds(options.columns) : breadboardTerminalIds;
        super(id, "Breadboard", ids.map(id => new Terminal(id, id, "bidirectional")));
        this.options = options;
    }

    getProperties() {
        const rows = this.options?.columns ?? BREADBOARD_ROWS;
        return { rows, connectedGroups: rows * HALVES.length, powerRails: BREADBOARD_RAILS.length };
    }

    // Each column has two terminal strips. Long boards can split their power rails in the middle.
    getConnectedTerminalGroups(): string[][] {
        const columns = this.options?.columns ?? BREADBOARD_ROWS;
        const split = this.options?.railSplitAfter ?? BREADBOARD_ROWS;
        const groups = Array.from({ length: columns }, (_, column) => HALVES.map(half => half.map(row => `${row}${column + 1}`))).flat();
        for (const rail of BREADBOARD_RAILS) {
            if (columns > BREADBOARD_ROWS && !this.options?.continuousRails?.includes(rail)) {
                groups.push(columnsOf(rail, split), columnsOf(rail, columns - split, split));
            } else {
                groups.push(columnsOf(rail, columns));
            }
        }
        return groups;
    }
}
