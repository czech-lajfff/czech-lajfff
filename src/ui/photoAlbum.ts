import { t } from '../i18n';
import type { PhoneApp } from './Phone';

interface Thumbnail { id: number; image: string; hasOriginal?: boolean }

/** Samostatná lokální databáze; herní save ani server fotografie nedostávají. */
async function inAlbum<T>(mode: IDBTransactionMode, operation: (photos: IDBObjectStore, originals: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('prague-life-photo-album', 2);
    req.onupgradeneeded = e => {
      if (e.oldVersion < 1) req.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
      req.result.createObjectStore('originals');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['photos', 'originals'], mode);
      const req = operation(tx.objectStore('photos'), tx.objectStore('originals'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function savePhoto(source: HTMLCanvasElement, png: Blob): Promise<IDBValidKey> {
  const thumb = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(source.width, source.height));
  thumb.width = Math.max(1, Math.round(source.width * scale));
  thumb.height = Math.max(1, Math.round(source.height * scale));
  thumb.getContext('2d')!.drawImage(source, 0, 0, thumb.width, thumb.height);
  const image = thumb.toDataURL('image/jpeg', .8);
  return inAlbum('readwrite', (photos, originals) => {
    const req = photos.add({ image, hasOriginal: true });
    req.onsuccess = () => originals.add(png, req.result);
    return req;
  });
}

export function phoneAlbum(): PhoneApp {
  function page(): [string, string] {
    // Telefon vloží HTML synchronně. Po návratu z IDB měníme jen původní uzel,
    // nikdy novou obrazovku, na kterou mohl hráč mezitím přejít.
    queueMicrotask(async () => {
      const list = document.querySelector<HTMLElement>('#phone-photo-album');
      if (!list) return;
      try {
        const photos: Thumbnail[] = await inAlbum('readonly', s => s.getAll());
        if (!photos.length) list.textContent = t('studio.empty');
        for (const photo of photos.reverse()) {
          const row = document.createElement('div'), img = document.createElement('img'), button = document.createElement('button');
          row.className = 'row';
          img.alt = t('studio.thumbnail'); img.loading = 'lazy'; img.style.width = '60%';
          if (photo.image.startsWith('data:image/jpeg;base64,')) img.src = photo.image;
          button.textContent = t('studio.delete');
          button.onclick = async () => {
            button.disabled = true;
            try {
              await inAlbum('readwrite', (photos, originals) => {
                originals.delete(photo.id);
                return photos.delete(photo.id);
              });
              row.remove();
              if (!list.childElementCount) list.textContent = t('studio.empty');
            } catch { button.disabled = false; list.prepend(t('studio.albumError')); }
          };
          const share = document.createElement('button');
          share.dataset.download = '';
          share.textContent = t(photo.hasOriginal ? 'studio.download' : 'studio.downloadThumb');
          share.onclick = async () => {
            try {
              const a = document.createElement('a');
              if (photo.hasOriginal) {
                const png = await inAlbum<Blob>('readonly', (_, originals) => originals.get(photo.id));
                a.href = URL.createObjectURL(png);
                setTimeout(() => URL.revokeObjectURL(a.href), 60000);
              } else a.href = img.src; // Verze 1 ukládala jen JPEG náhled.
              a.download = `Praha-${photo.id}.${photo.hasOriginal ? 'png' : 'jpg'}`;
              a.click();
            } catch { list.prepend(t('studio.albumError')); }
          };
          const actions = document.createElement('div');
          actions.append(button, share);
          row.append(img, actions); list.append(row);
        }
      } catch { list.textContent = t('studio.albumError'); }
    });
    return [t('studio.album'), '<div id="phone-photo-album"></div>'];
  }
  return { id: 'photo-album', icon: '🖼️', get label() { return t('studio.album'); }, open: page };
}
