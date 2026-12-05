for fname in ['js/data.js', 'bon_lavazza_data.json', 'catalog.json']:
    with open(fname, 'r', encoding='utf-8') as f:
        content = f.read()
    new_content = content.replace('.jpg"', '.webp"')
    with open(fname, 'w', encoding='utf-8') as f:
        f.write(new_content)
    print(f'Updated {fname} to .webp')
