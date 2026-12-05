import re

with open('index.html', 'r', encoding='utf-8') as f:
    content = f.read()

print('=== HEADINGS ===')
for m in re.finditer(r'<(h[1-6])[^>]*>(.*?)</\1>', content, re.IGNORECASE | re.DOTALL):
    text = re.sub(r'<[^>]+>', '', m.group(2)).strip()
    # collapse whitespace
    text = ' '.join(text.split())
    print(f'{m.group(1)}: {text[:70]}')

print('\n=== IMAGES AUDIT ===')
imgs = re.findall(r'<img\s+([^>]+)>', content, re.IGNORECASE)
print(f'Total <img> tags: {len(imgs)}')
for i, attrs in enumerate(imgs):
    alt = re.search(r'alt=["\']([^"\']*)["\']', attrs)
    src = re.search(r'src=["\']([^"\']*)["\']', attrs)
    loading = re.search(r'loading=["\']([^"\']*)["\']', attrs)
    alt_val = alt.group(1) if alt else 'MISSING'
    src_val = src.group(1) if src else 'UNKNOWN'
    load_val = loading.group(1) if loading else 'MISSING'
    if alt_val in ('MISSING', '') or load_val == 'MISSING':
        print(f'[{i}] src={src_val} | alt={alt_val} | loading={load_val}')

print('\n=== INTERNAL LINKS AUDIT ===')
hrefs = re.findall(r'href=["\'](#[^"\']+)["\']', content)
ids = set(re.findall(r'id=["\']([^"\']+)["\']', content))
print(f'Found {len(hrefs)} anchor links. Unique: {set(hrefs)}')
for h in set(hrefs):
    target = h[1:]
    if target not in ids:
        print(f'Broken anchor target: {h} (id "{target}" not found!)')
    else:
        print(f'Anchor OK: {h}')

print('\n=== JS RENDERED IMAGES / DYNAMIC CONTENT ===')
# Check app.js for dynamic image rendering
with open('js/app.js', 'r', encoding='utf-8') as f:
    app_js = f.read()
js_imgs = re.findall(r'<img[^>]+>', app_js)
print(f'Found {len(js_imgs)} <img> tags in js/app.js')
for img in js_imgs:
    print('JS img:', img)
