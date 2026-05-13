export class BaseAdapter {
  constructor(platform) {
    this.platform = platform;
  }

  async run() {
    throw new Error(`适配器尚未实现：${this.platform.id}`);
  }

  emit(onEvent, type, payload = {}) {
    onEvent({
      platformId: this.platform.id,
      platformName: this.platform.name,
      type,
      ...payload
    });
  }

  emitStage(onEvent, stage, message, payload = {}) {
    this.emit(onEvent, "start", {
      stage,
      message,
      ...payload
    });
  }
}
