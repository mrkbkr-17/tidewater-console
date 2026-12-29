import type { Query } from "@tanstack/react-query";
import { busyPoll } from "@/lib/busy";
import type { PageDoc } from "@/lib/plugins";

/** A page that says `running` is read again this often, without holding its buttons as `busy` does. */
export const RUNNING_POLL = 2_000;
/** An empty list that says how to put something in it (`empty_next`) is read again this often: what is done elsewhere, in Settings or another window, shows here by itself. */
export const EMPTY_POLL = 5_000;
/** react-query's refetchInterval for a page: as busyPoll, and quicker while it says that its work runs or waits for its first row. */
export const pagePoll = (query: Query<PageDoc, Error, PageDoc, readonly unknown[]>): number | false =>
  (query.state.status !== "error" && query.state.data?.kind === "detail" && query.state.data.running ? RUNNING_POLL
    : busyPoll(query) || (query.state.status !== "error" && query.state.data?.empty_next && !query.state.data.rows?.length ? EMPTY_POLL : false));
