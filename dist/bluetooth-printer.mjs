// Fill these fields only after a real printer model and its protocol are known.
// A BLE connection alone does not mean the printer can accept a PDF or settings.
export const bluetoothPrinterProfile = Object.freeze({
  model: "",
  serviceUuid: "",
  writeCharacteristicUuid: "",
  printProtocol: "",
  supportsA4: null,
  supportsColor: null,
  supportsDuplex: null,
});

export function bluetoothEnvironment({ secureContext, bluetooth }) {
  if (!secureContext) return "蓝牙连接需要 HTTPS 页面。";
  if (!bluetooth) return "当前浏览器不支持网页蓝牙连接；可改用支持 Web Bluetooth 的浏览器验证。";
  return "可选择附近的 BLE 设备；真实打印还需具体型号的打印协议。";
}

export async function connectBleDevice(bluetooth, profile = bluetoothPrinterProfile) {
  if (!bluetooth?.requestDevice) throw new Error("当前浏览器不支持网页蓝牙连接");
  const options = { acceptAllDevices: true };
  if (profile.serviceUuid) options.optionalServices = [profile.serviceUuid];
  const device = await bluetooth.requestDevice(options);
  if (!device.gatt) throw new Error("所选设备未提供 BLE GATT 连接");
  const server = await device.gatt.connect();
  let characteristic = null;
  if (profile.serviceUuid && profile.writeCharacteristicUuid) {
    const service = await server.getPrimaryService(profile.serviceUuid);
    characteristic = await service.getCharacteristic(profile.writeCharacteristicUuid);
    if (!characteristic.properties.write && !characteristic.properties.writeWithoutResponse) {
      server.disconnect();
      throw new Error("所选特征值不支持写入打印数据");
    }
  }
  return { device, server, characteristic };
}
