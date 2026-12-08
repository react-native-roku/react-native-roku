type FileInfo = { exists: boolean; isDirectory?: boolean; size?: number };
export type TemporaryFiles = {
  readDirectoryAsync(uri: string): Promise<string[]>;
  getInfoAsync(uri: string): Promise<FileInfo>;
};

export async function countTemporaryFiles(files: TemporaryFiles) {
  const pending = ["tmp:/"];
  let count = 0;
  let bytes = 0;
  for (const directory of pending) {
    for (const name of await files.readDirectoryAsync(directory)) {
      const uri = directory + encodeURIComponent(name);
      const detail = await files.getInfoAsync(uri);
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
