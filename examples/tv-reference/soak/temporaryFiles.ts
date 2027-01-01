type FileInfo = { exists: boolean; isDirectory?: boolean; size?: number };
type TemporaryFiles = {
  request(options: { op: "list" | "info"; uri: string }): Promise<unknown>;
};

export async function countTemporaryFiles(files: TemporaryFiles) {
  const pending = ["tmp:/"];
  let count = 0;
  let bytes = 0;
  for (const directory of pending) {
    const names = await files.request({ op: "list", uri: directory });
    if (!Array.isArray(names)) throw Error("Missing temporary directory listing");
    for (const name of names) {
      const uri = directory + encodeURIComponent(name);
      const detail = (await files.request({ op: "info", uri })) as FileInfo;
      if (!detail.exists) continue;
      if (detail.isDirectory) pending.push(uri + "/");
      else {
        if (detail.size === undefined) throw Error("Temporary file size was not reported");
        count++;
        bytes += detail.size;
      }
    }
  }
  return { count, bytes };
}
