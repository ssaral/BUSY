/** Everything a report needs: masters plus vouchers. */
import type { BooksContext } from "./voucher.ts";
import type { Voucher } from "./voucher-lifecycle.ts";

export interface Books extends BooksContext {
  /** Any mix of versions and states. Reports pick the ones that count. */
  readonly vouchers: readonly Voucher[];
  /** Also count vouchers the server has not accepted yet, as an offline device does. */
  readonly includeProvisional?: boolean;
}
