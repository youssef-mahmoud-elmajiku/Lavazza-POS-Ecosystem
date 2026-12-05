import subprocess
import time
import re
import sys

def run_serveo():
    while True:
        try:
            print("[Tunnel] Starting Serveo SSH tunnel...", flush=True)
            proc = subprocess.Popen(
                ['ssh', '-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-R', '80:localhost:3000', 'serveo.net'],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True
            )
            for line in iter(proc.stdout.readline, ''):
                line_str = line.strip()
                print(f"[Serveo] {line_str}", flush=True)
                if 'Forwarding HTTP traffic from' in line_str:
                    m = re.search(r'https://[^\s]+', line_str)
                    if m:
                        url = m.group(0)
                        with open('LIVE_URL.txt', 'w', encoding='utf-8') as f:
                            f.write(url + '\n')
                        print(f"\n==========================================", flush=True)
                        print(f"🚀 LIVE PUBLIC URL: {url}", flush=True)
                        print(f"==========================================\n", flush=True)
            proc.wait()
        except Exception as e:
            print(f"[Tunnel Error] {e}", flush=True)
        print("[Tunnel] Reconnecting in 3 seconds...", flush=True)
        time.sleep(3)

if __name__ == '__main__':
    run_serveo()
