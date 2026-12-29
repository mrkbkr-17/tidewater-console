import { getFile } from "@/lib/api";

/** A file saved by the browser as a download. */
export const save = {
  /** One the server has. It is read first, so a refusal is said on the page and not saved as the file. */
  async file(from: string, name: string) { save.blob(await getFile(from), name); },
  /** One the page has already, letter for letter. */
  text(text: string, name: string, type = "application/json") { save.blob(new Blob([text], { type }), name); },
  csv(text: string, name: string) { save.text(text, name, "text/csv;charset=utf-8"); },
  blob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
