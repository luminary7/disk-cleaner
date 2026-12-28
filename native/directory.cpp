// 只读 Windows 目录枚举。所有 JavaScript 值只在主线程创建。
#include <napi.h>
#include <windows.h>
#include <algorithm>
#include <atomic>
#include <execution>
#include <string>
#include <vector>

using namespace Napi;
using std::wstring;

static String text(Env env, const wstring& name) {
  return String::New(env, reinterpret_cast<const char16_t*>(name.data()), name.size());
}

struct File {
  wstring name;
  double bytes;
  double mtime;
};

struct Folder {
  wstring path;
  std::vector<wstring> directories;
  std::vector<File> files;
  unsigned count = 0;
  double size = 0, largeSize = 0;
  DWORD error = 0;

  void read(double minSize, bool summarize, std::atomic<int>* remaining, int64_t offset) {
    WIN32_FIND_DATAW data;
    const auto pattern = L"\\\\?\\" + path + L"*";
    HANDLE handle = FindFirstFileExW(pattern.c_str(), FindExInfoBasic, &data,
                                      FindExSearchNameMatch, nullptr, 0);
    if (handle == INVALID_HANDLE_VALUE) {
      error = GetLastError();
      return;
    }
    do {
      // 不跟随符号链接、目录联接或云占位文件。
      if (data.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
      const auto name = data.cFileName;
      if (data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
        if (offset < 0 && wcscmp(name, L".") && wcscmp(name, L"..")) directories.emplace_back(name);
        continue;
      }
      // 仅本层分页时，跳过前几批并多探测一个文件，避免保留整页之外的记录。
      if (remaining) {
        if (offset > 0) { --offset; continue; }
        if (remaining->fetch_sub(1) <= 0) { FindClose(handle); return; }
      }
      ++count;
      const double bytes = data.nFileSizeHigh * 4294967296.0 + data.nFileSizeLow;
      // 盘根的文件名交回 JS 统一过滤系统文件，其余目录只保留汇总值。
      if (summarize && path.size() != 3) {
        size += bytes;
        if (bytes >= minSize) largeSize += bytes;
        continue;
      }
      if (!summarize && bytes < minSize) continue;
      const auto& time = data.ftLastWriteTime;
      const auto ticks = (static_cast<int64_t>(time.dwHighDateTime) << 32 | time.dwLowDateTime)
                         - 116444736000000000LL;
      // 先减去 Windows 纪元再转换，避免丢失与 Node stat 比对所需的小数精度。
      files.push_back({name, bytes, (ticks / 10000000) * 1000.0 + (ticks % 10000000) / 10000.0});
    } while (FindNextFileW(handle, &data));
    DWORD last = GetLastError();
    if (last != ERROR_NO_MORE_FILES) error = last;
    FindClose(handle);
  }
};

enum class ReadMode { Files, Summary, Page };

class ReadBatch : public AsyncWorker {
  std::vector<Folder> folders;
  double minSize;
  bool summarize, limited;
  int64_t offset = -1;
  std::atomic<int> remaining{0};
 public:
  explicit ReadBatch(const CallbackInfo& info, ReadMode mode = ReadMode::Files)
      : AsyncWorker(info[info.Length() - 1].As<Function>()), summarize(mode == ReadMode::Summary), limited(info.Length() == 4) {
    auto paths = info[0].As<Array>();
    if (mode == ReadMode::Page) {
      offset = info[1].As<Number>().Int64Value();
      minSize = 0;
    } else minSize = info[1].As<Number>().DoubleValue();
    if (limited) remaining = info[2].As<Number>().Int32Value();
    folders.resize(paths.Length());
    for (uint32_t i = 0; i < folders.size(); ++i) {
      auto path = paths.Get(i).As<String>().Utf16Value();
      folders[i].path.assign(path.begin(), path.end());
    }
  }

  void Execute() override {
    std::for_each(std::execution::par, folders.begin(), folders.end(),
                  [this](Folder& folder) { folder.read(minSize, summarize, limited ? &remaining : nullptr, offset); });
  }

  void OnOK() override {
    auto env = Env();
    // 并行目录共享本批剩余额度，超限不返回截断的文件清单。
    if (limited && offset < 0 && remaining < 0) {
      Callback().Call({env.Null(), env.Null()});
      return;
    }
    auto results = Array::New(env, folders.size());
    for (uint32_t i = 0; i < folders.size(); ++i) {
      HandleScope scope(env);
      const auto& folder = folders[i];
      auto row = Object::New(env);
      auto dirs = Array::New(env, folder.directories.size());
      uint32_t n = 0;
      for (const auto& name : folder.directories) dirs.Set(n++, text(env, name));
      if (summarize) {
        row.Set("size", folder.size);
        row.Set("largeSize", folder.largeSize);
      }
      if (offset >= 0) row.Set("hasMore", remaining < 0);
      // 每三个元素表示一条文件记录，避免为被过滤的小文件分配 JS 对象。
      auto files = Array::New(env, folder.files.size() * 3);
      n = 0;
      for (const auto& file : folder.files) {
        files.Set(n++, text(env, file.name));
        files.Set(n++, file.bytes);
        files.Set(n++, file.mtime);
      }
      row.Set("dirs", dirs);
      row.Set("files", files);
      row.Set("count", folder.count);
      row.Set("error", folder.error);
      results.Set(i, row);
    }
    Callback().Call({env.Null(), results});
  }
};

struct Drive {
  wstring root, label;
  ULARGE_INTEGER free{}, total{};
};

class Drives : public AsyncWorker {
  std::vector<Drive> drives;
 public:
  explicit Drives(const CallbackInfo& info) : AsyncWorker(info[0].As<Function>()) {}
  void Execute() override {
    auto mask = GetLogicalDrives();
    for (int i = 0; i < 26; ++i) {
      if (!(mask & (1u << i))) continue;
      Drive drive;
      drive.root = L"A:\\";
      drive.root[0] += static_cast<wchar_t>(i);
      auto path = drive.root.c_str();
      const UINT type = GetDriveTypeW(path);
      if (type != DRIVE_FIXED && type != DRIVE_REMOVABLE && type != DRIVE_RAMDISK) continue;
      if (!GetDiskFreeSpaceExW(path, &drive.free, &drive.total, nullptr)) continue;
      wchar_t label[MAX_PATH + 1] = {};
      if (GetVolumeInformationW(path, label, MAX_PATH + 1, nullptr, nullptr, nullptr, nullptr, 0))
        drive.label = label;
      drives.push_back(drive);
    }
  }
  void OnOK() override {
    auto env = Env();
    auto result = Array::New(env, drives.size());
    uint32_t n = 0;
    for (const auto& drive : drives) {
      auto row = Object::New(env);
      row.Set("path", text(env, drive.root));
      row.Set("label", text(env, drive.label));
      row.Set("free", static_cast<double>(drive.free.QuadPart));
      row.Set("total", static_cast<double>(drive.total.QuadPart));
      result.Set(n++, row);
    }
    Callback().Call({env.Null(), result});
  }
};

static Object init(Env env, Object exports) {
  exports.Set("read", Function::New(env, [](const CallbackInfo& args) { (new ReadBatch(args))->Queue(); }));
  exports.Set("summarize", Function::New(env, [](const CallbackInfo& args) { (new ReadBatch(args, ReadMode::Summary))->Queue(); }));
  exports.Set("readPage", Function::New(env, [](const CallbackInfo& args) { (new ReadBatch(args, ReadMode::Page))->Queue(); }));
  exports.Set("drives", Function::New(env, [](const CallbackInfo& args) { (new Drives(args))->Queue(); }));
  return exports;
}
NODE_API_MODULE(directory, init)
