#include <windows.h>
#include <wchar.h>
#include <stdio.h>
#include <string.h>
#include "command.h"

#ifdef INSTALLER
extern const unsigned char payload_start[], payload_end[];
#endif

static int fail(const wchar_t *msg) {
    MessageBoxW(NULL, msg, L"RAINY QR Secure", MB_OK | MB_ICONERROR);
    return 1;
}

int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR args, int show) {
    wchar_t directory[32768], system[MAX_PATH];
    if (!GetModuleFileNameW(NULL, directory, 32768) || !GetSystemDirectoryW(system, MAX_PATH)) {
        return fail(L"Could not locate the application or Windows PowerShell.");
    }
    wchar_t *separator = wcsrchr(directory, L'\\');
    if (!separator) return fail(L"Could not locate the application directory.");
    *separator = 0;
    SetEnvironmentVariableW(L"RAINY_DESKTOP_DIR", directory);
#ifdef INSTALLER
    wchar_t temp[MAX_PATH], archive[MAX_PATH];
    if (!GetTempPathW(MAX_PATH, temp) || !GetTempFileNameW(temp, L"rqr", 0, archive)) {
        return fail(L"Could not create the temporary setup archive.");
    }
    HANDLE file = CreateFileW(archive, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY, NULL);
    if (file == INVALID_HANDLE_VALUE) return fail(L"Could not open the setup archive.");
    DWORD written = 0, size = (DWORD)(payload_end - payload_start);
    BOOL success = WriteFile(file, payload_start, size, &written, NULL);
    CloseHandle(file);
    if (!success || written != size) {
        DeleteFileW(archive);
        return fail(L"Could not write the setup archive.");
    }
    SetEnvironmentVariableW(L"RAINY_DESKTOP_ARCHIVE", archive);
#endif
    SetEnvironmentVariableW(L"RAINY_DESKTOP_UNINSTALL", strcmp(args, "--uninstall") == 0 ? L"1" : L"0");
    wchar_t executable[MAX_PATH];
    if (swprintf(executable, MAX_PATH, L"%ls\\WindowsPowerShell\\v1.0\\powershell.exe", system) < 0) {
        return fail(L"Could not locate Windows PowerShell.");
    }
    wchar_t command[32768];
    if (swprintf(command, 32768, L"\"%ls\" -NoLogo -NoProfile -NonInteractive -STA -EncodedCommand %ls", executable, encoded_command) < 0) {
        return fail(L"Could not prepare the application startup command.");
    }
    STARTUPINFOW startup = { .cb = sizeof(startup) };
    PROCESS_INFORMATION process;
    BOOL launched = CreateProcessW(executable, command, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, directory, &startup, &process);
    if (launched) {
        CloseHandle(process.hThread);
        CloseHandle(process.hProcess);
        return 0;
    }
#ifdef INSTALLER
    DeleteFileW(archive);
#endif
    return fail(L"Windows PowerShell could not start.");
}
