// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Reading the big price a second time, on the phone: the price area (from the "€"
// to the cents) is cut out of the photo, shrunk so the price is the size of
// ordinary text, and read with ML Kit again. Two sizes are tried. Why, and what is
// done with the result, is in lib/priceReread.ts.
// Used by hooks/useLabelScanner.ts (scans) and hooks/usePhotoFolderReader.ts (tests).

import { recognizeText } from '@infinitered/react-native-mlkit-text-recognition';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { centsFound, priceFromReread, rereadBox, type Reread } from '../lib/priceReread';

// Heights to shrink the price area to, in pixels: about the size ML Kit reads best
const TRY_HEIGHTS = [72, 140];

// null when nothing is missing, or the photo couldn't be cut; never throws
export async function rereadPrice(uri: string, pieces: OcrPiece[], frame: { width: number; height: number }): Promise<Reread | null> {
  const box = rereadBox(pieces, frame);
  const cents = centsFound(pieces);
  if (!box || !cents) return null;
  let text = '';
  for (const height of TRY_HEIGHTS) {
    try {
      const image = await ImageManipulator.manipulate(uri)
        .crop({ originX: box.x, originY: box.y, width: box.width, height: box.height })
        .resize({ height })
        .renderAsync();
      const saved = await image.saveAsync({ compress: 0.95, format: SaveFormat.JPEG });
      text = (await recognizeText(saved.uri)).text ?? '';
      if (priceFromReread(text, cents) !== null) return { box, text };
    } catch {
      // try the next size
    }
  }
  return { box, text }; // read, but nothing usable: saved for testing all the same
}
