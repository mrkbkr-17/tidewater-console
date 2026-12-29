import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";
import { noAnswer } from "./lost";

/**
 * How reads and changes behave on a slow or flaky network.
 *
 * networkMode "always": the library's default holds every call back while the browser says it is offline. A page then showed
 * neither "Loading" nor a reason, a Save stayed on "Saving…", and the change was sent by itself once the network was back,
 * which no change here may be. A console on this same machine also answers with no network at all. Now a call is made and
 * its failure said at once.
 *
 * Who is signed in ("me") is what tells whether the console is there (shell/AwayBar.tsx). Anything else that gets no answer has it
 * asked at once, so the page says so within a second or two of a press, not at its next look.
 */
export function newClient(): QueryClient {
  const lookNow = (e: unknown) => {
    if (noAnswer(e) && client.getQueryState(["me"])?.status === "success")
      void client.refetchQueries({ queryKey: ["me"], exact: true, type: "active" }, { cancelRefetch: false });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: lookNow }),
    mutationCache: new MutationCache({ onError: lookNow }),
    defaultOptions: {
      queries: {
        staleTime: 15_000, networkMode: "always",
        // "always" switches this off unless it is asked for: what is old is read again when the network is back.
        refetchOnReconnect: true,
        // No answer (status 0) is not tried again here: getJson has already asked twice, or waited its full time.
        // Nor is a busy answer (429): getJson sat out the wait the console named, and asking again at once only adds to it.
        retry: (count, e) => count < 1 && !(e instanceof ApiError && (e.status === 0 || e.status === 429)),
      },
      mutations: { networkMode: "always", retry: false },
    },
  });
  return client;
}
