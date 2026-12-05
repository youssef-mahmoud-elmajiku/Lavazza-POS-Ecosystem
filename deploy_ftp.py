import os
import sys
import ftplib
import time

FTP_HOST = 'ftpupload.net'
FTP_USER = 'if0_39017904'
FTP_PASS = 'cabo1295'
REMOTE_ROOT = '/lavazza.ct.ws/htdocs'

INCLUDE_FILES = [
    'index.html',
    '.htaccess',
    'catalog.json',
    'bon_lavazza_data.json',
    'robots.txt',
    'sitemap.xml',
    'llms.txt'
]

INCLUDE_DIRS = [
    'css',
    'js',
    'admin',
    'api',
    'assets'
]

def ensure_remote_dir(ftp, rel_dir, known_dirs):
    if not rel_dir or rel_dir == '.' or rel_dir in known_dirs:
        return
    parts = rel_dir.replace('\\', '/').split('/')
    cur = ''
    for p in parts:
        cur = f"{cur}/{p}" if cur else p
        if cur not in known_dirs:
            try:
                ftp.cwd(REMOTE_ROOT)
                ftp.mkd(cur)
                print(f"  [Directory Created] {cur}", flush=True)
            except ftplib.error_perm:
                pass
            known_dirs.add(cur)

def main():
    print("=" * 60, flush=True)
    print("Connecting to ftpupload.net via Passive FTP...", flush=True)
    print("=" * 60, flush=True)
    
    t0 = time.time()
    ftp = ftplib.FTP(FTP_HOST, timeout=30)
    ftp.login(FTP_USER, FTP_PASS)
    ftp.set_pasv(True)
    print(f"[FTP Connected] User: {FTP_USER}", flush=True)
    
    ftp.cwd(REMOTE_ROOT)
    print(f"[Remote Working Dir] {ftp.pwd()}", flush=True)

    known_dirs = set()

    # 1. Root files
    print("\n--- Uploading Root Files ---", flush=True)
    for f in INCLUDE_FILES:
        if os.path.exists(f):
            sz = os.path.getsize(f) / 1024
            ftp.cwd(REMOTE_ROOT)
            with open(f, 'rb') as fp:
                ftp.storbinary(f'STOR {f}', fp, blocksize=65536)
            print(f"  [✓ Uploaded] {f} ({sz:.1f} KB)", flush=True)
        else:
            print(f"  [Skip] {f} not found locally", flush=True)

    # 2. Directories
    print("\n--- Uploading Directories Recursively ---", flush=True)
    count = 0
    for base_dir in INCLUDE_DIRS:
        if not os.path.exists(base_dir):
            continue
        for root, dirs, files in os.walk(base_dir):
            rel_dir = os.path.relpath(root, '.').replace('\\', '/')
            ensure_remote_dir(ftp, rel_dir, known_dirs)
            
            for file in files:
                local_path = os.path.join(root, file)
                rel_path = os.path.relpath(local_path, '.').replace('\\', '/')
                sz = os.path.getsize(local_path) / 1024
                
                # Navigate to the target remote directory
                ftp.cwd(f"{REMOTE_ROOT}/{rel_dir}")
                with open(local_path, 'rb') as fp:
                    ftp.storbinary(f'STOR {file}', fp, blocksize=65536)
                
                count += 1
                print(f"  [{count}] {rel_path} ({sz:.1f} KB)", flush=True)

    ftp.quit()
    elapsed = time.time() - t0
    print("\n" + "=" * 60, flush=True)
    print(f"SUCCESS: Uploaded {count + len(INCLUDE_FILES)} files in {elapsed:.1f} seconds!", flush=True)
    print("Live Website: https://lavazza.ct.ws", flush=True)
    print("Admin Portal: https://lavazza.ct.ws/admin/", flush=True)
    print("API Health:   https://lavazza.ct.ws/api/health", flush=True)
    print("=" * 60, flush=True)

if __name__ == '__main__':
    main()
