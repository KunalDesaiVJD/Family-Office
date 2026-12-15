import "server-only";

import { fetchExpiries, fetchOptionChain } from "@/app/(app)/broker-hub/option-chain/actions";
import { stockQuote } from "@/app/(app)/broker-hub/stock/actions";
import { loadChart, loadTerminal, loadWatchRail } from "@/app/(app)/broker-hub/trade/marketActions";

/** Background reads served by /api/read. Each checks the session itself. */
export const READERS = {
  loadTerminal,
  loadWatchRail,
  loadChart,
  stockQuote,
  fetchExpiries,
  fetchOptionChain,
};

export type Readers = typeof READERS;
export type ReaderName = keyof Readers;
