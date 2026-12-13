// A printer-independent description of what each selected file needs.
// The original File stays in memory; this module never uploads or prints it.
export const PRINT_TARGET = Object.freeze({
  paperSize: "A4",
  transport: "bluetooth",
});

export function buildPrintJob(files, items) {
  const byId = new Map(files.map(entry => [entry.id, entry]));
  if (!items.length || items.length !== files.length) throw new Error("打印文件与设置不一致");

  const documents = items.map((item, index) => {
    const entry = byId.get(item.id);
    if (!entry?.file || typeof entry.file.arrayBuffer !== "function") {
      throw new Error(`第 ${index + 1} 份文件缺少原始内容，请重新选择文件`);
    }
    if (!["bw", "color"].includes(item.color) || !["single", "double"].includes(item.sides)) {
      throw new Error(`第 ${index + 1} 份文件的打印设置尚未完成`);
    }
    if (!Number.isInteger(item.copies) || item.copies < 1 || item.copies > 99) {
      throw new Error(`第 ${index + 1} 份文件的份数无效`);
    }
    return {
      file: entry.file,
      name: entry.name,
      mimeType: entry.file.type || "application/octet-stream",
      bytes: entry.file.size,
      settings: {
        paperSize: PRINT_TARGET.paperSize,
        color: item.color,
        sides: item.sides,
        copies: item.copies,
      },
    };
  });

  return { transport: PRINT_TARGET.transport, documents };
}

export function printJobManifest(job) {
  return {
    version: 1,
    transport: job.transport,
    documents: job.documents.map(({ name, mimeType, bytes, settings }) => ({
      name, mimeType, bytes, settings,
    })),
  };
}

export function documentsNeedingConversion(job) {
  return job.documents.filter(document =>
    document.mimeType !== "application/pdf" && !document.name.toLowerCase().endsWith(".pdf")
  ).map(document => document.name);
}
