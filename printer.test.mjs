import assert from "node:assert/strict";
import { buildPrintJob, printJobManifest, documentsNeedingConversion } from "./dist/print-job.mjs";
import { bluetoothEnvironment, connectBleDevice } from "./dist/bluetooth-printer.mjs";

const pdf = { type: "application/pdf", size: 14, arrayBuffer: async () => new ArrayBuffer(14) };
const docx = { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 20, arrayBuffer: async () => new ArrayBuffer(20) };
const files = [
  { id: "a", name: "讲义.pdf", file: pdf },
  { id: "b", name: "封面.docx", file: docx },
];
const items = [
  { id: "a", color: "bw", sides: "double", copies: 2 },
  { id: "b", color: "color", sides: "single", copies: 1 },
];
const job = buildPrintJob(files, items);
assert.equal(job.documents[0].file, pdf, "原始文件应保留在任务中");
assert.deepEqual(job.documents[0].settings, { paperSize: "A4", color: "bw", sides: "double", copies: 2 });
assert.deepEqual(documentsNeedingConversion(job), ["封面.docx"]);
const manifest = printJobManifest(job);
assert.equal(manifest.documents[1].settings.color, "color");
assert.equal(JSON.stringify(manifest).includes("arrayBuffer"), false, "导出配置不得包含文件内容");
assert.throws(() => buildPrintJob([{ id: "a", name: "讲义.pdf" }], [items[0]]), /缺少原始内容/);
assert.throws(() => buildPrintJob(files, [{ ...items[0], sides: null }, items[1]]), /尚未完成/);

let selected = false;
const fakeBluetooth = {
  requestDevice: async options => {
    assert.equal(options.acceptAllDevices, true);
    selected = true;
    return { name: "测试设备", gatt: { connect: async () => ({ connected: true }) } };
  },
};
const connection = await connectBleDevice(fakeBluetooth);
assert.equal(selected, true);
assert.equal(connection.server.connected, true);
assert.equal(connection.characteristic, null, "未知型号不得假定存在打印通道");
const writable = { properties: { write: true, writeWithoutResponse: false } };
const configuredConnection = await connectBleDevice({
  requestDevice: async options => {
    assert.deepEqual(options.optionalServices, ["printer-service"]);
    return {
      gatt: {
        connect: async () => ({
          getPrimaryService: async service => {
            assert.equal(service, "printer-service");
            return { getCharacteristic: async characteristic => {
              assert.equal(characteristic, "printer-write");
              return writable;
            } };
          },
        }),
      },
    };
  },
}, { serviceUuid: "printer-service", writeCharacteristicUuid: "printer-write" });
assert.equal(configuredConnection.characteristic, writable);
assert.match(bluetoothEnvironment({ secureContext: true, bluetooth: null }), /不支持/);
console.log("打印任务与蓝牙连接准备测试通过");
