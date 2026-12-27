#!/usr/bin/env node
/**
 * Công cụ tạo linh vật tự động theo bộ xương chuẩn: node tools/linh-vat.mjs <mo-ta | tao | kiem | xem | bo> …
 * Chạy `node tools/linh-vat.mjs help`, hoặc `mo-ta --vi-du` để bắt đầu. Chỉ dùng khi phát triển (tools/package.mjs DEV_ONLY).
 */
import { chay } from './linh-vat/lenh.mjs';

process.exitCode = await chay(process.argv.slice(2));
