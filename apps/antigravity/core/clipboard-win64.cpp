// One request per process. Read the complete payload before taking ownership.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

static bool readExact(void* data, DWORD size) {
    BYTE* cursor = static_cast<BYTE*>(data);
    while (size) {
        DWORD got = 0;
        if (!ReadFile(GetStdHandle(STD_INPUT_HANDLE), cursor, size, &got, nullptr) || !got)
            return false;
        cursor += got;
        size -= got;
    }
    return true;
}

struct Block {
    HGLOBAL memory = nullptr;
    ~Block() { if (memory) GlobalFree(memory); }

    bool load(DWORD bytes, DWORD terminator) {
        memory = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, SIZE_T(bytes) + terminator);
        if (!memory) return false;
        void* addr = GlobalLock(memory);
        if (!addr) return false;
        bool ok = readExact(addr, bytes);
        GlobalUnlock(memory);
        return ok;
    }

    bool publish(UINT format) {
        if (!SetClipboardData(format, memory)) return false;
        memory = nullptr;  // Windows now owns the block.
        return true;
    }
};

int main() {
    struct { DWORD textBytes, htmlBytes, checkSequence, sequence; } header{};
    if (!readExact(&header, sizeof(header)) || header.textBytes % 2 ||
        header.checkSequence > 1 || header.textBytes > 16 * 1024 * 1024 ||
        header.htmlBytes > 64 * 1024 * 1024) return 2;
    Block text, html;
    if (!text.load(header.textBytes, 2)) return 2;
    UINT format = 0;
    if (header.htmlBytes) {
        format = RegisterClipboardFormatW(L"HTML Format");
        if (!format || !html.load(header.htmlBytes, 1)) return 2;
    }
    HWND owner = CreateWindowExW(0, L"STATIC", nullptr, 0, 0, 0, 0, 0,
                                 HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);
    if (!owner) return 1;
    int status = 1;
    for (int i = 0; i < 12; ++i) {
        if (!OpenClipboard(owner)) { Sleep(20); continue; }
        if (header.checkSequence && GetClipboardSequenceNumber() != header.sequence) status = 3;
        else if (EmptyClipboard() && text.publish(CF_UNICODETEXT) &&
                 (!format || html.publish(format))) status = 0;
        if (!CloseClipboard()) status = 1;
        break;
    }
    DestroyWindow(owner);
    return status;
}
