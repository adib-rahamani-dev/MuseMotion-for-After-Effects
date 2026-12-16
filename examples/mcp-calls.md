# نمونه فراخوانی‌های `MCP` در `MuseMotion`

دستیار هوش مصنوعی پس از اتصال به `mcp-server/src/cli.js` ابزارهای زیر را از طریق پروتکل `MCP` دریافت می‌کند.

## ۱. بررسی وضعیت پل و پروژه

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "get_bridge_status",
    "arguments": {}
  }
}
```

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "get_project_info",
    "arguments": {}
  }
}
```

## ۲. پیش‌نمایش تغییر فونت (`Dry Run`) و سپس اجرای واقعی

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "set_font",
    "arguments": {
      "scope": "all_compositions",
      "font": "Vazirmatn-Bold",
      "dryRun": true
    }
  }
}
```

```json
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "tools/call",
  "params": {
    "name": "set_font",
    "arguments": {
      "scope": "all_compositions",
      "font": "Vazirmatn-Bold",
      "dryRun": false,
      "idempotencyKey": "vazirmatn-bold-batch-1"
    }
  }
}
```

## ۳. گرفتن تصویر از فریم فعلی (`capture_current_frame`)

```json
{
  "jsonrpc": "2.0",
  "id": 5,
  "method": "tools/call",
  "params": {
    "name": "capture_current_frame",
    "arguments": {}
  }
}
```

پاسخ `MCP` علاوه بر متادیتای متنی، یک بلوک `image` با فرمت `image/png` برمی‌گرداند و فایل موقت روی `Bridge` به‌صورت خودکار حذف می‌شود.
