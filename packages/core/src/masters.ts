/** All masters needed for vouchers that carry stock. */
import type { Batch } from "./batches.ts";
import type { Godown } from "./godowns.ts";
import type { StockItem } from "./stock-items.ts";
import type { Unit } from "./units.ts";
import type { BooksContext } from "./voucher.ts";

export interface InventoryMasters {
  readonly units: ReadonlyMap<string, Unit>;
  readonly items: ReadonlyMap<string, StockItem>;
  readonly godowns: ReadonlyMap<string, Godown>;
  readonly batches: ReadonlyMap<string, Batch>;
}

export interface Masters extends BooksContext, InventoryMasters {}
