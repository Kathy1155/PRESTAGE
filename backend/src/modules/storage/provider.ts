export interface StorageProvider {
  put(key: string, content: Uint8Array, mimeType: string): Promise<void>;
  createSignedReadUrl(key: string, expiresInSeconds: number): Promise<string>;
  remove(key: string): Promise<void>;
}
// 未實作私人儲存服務前，原始影片只保留於使用者瀏覽器。
