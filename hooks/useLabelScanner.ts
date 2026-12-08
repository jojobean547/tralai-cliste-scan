// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Scanning a shelf price label: asks for the camera, opens the label camera
// (components/LabelCamera.tsx), cuts the photo to the box the shopper checked,
// shrinks it, reads it with ML Kit on the phone (no internet needed), and hands
// back a filled-in confirm card. The same photo is also checked for barcode stripes
// (the product's barcode printed on the label), which beat reading the tiny digits.
// When the big euro digit wasn't read (Dunnes' giant "2" in "€2.99"), the price area
// is read a second time (hooks/priceReread.ts).
// What happens to what was read is in lib/labelScan.ts.
// hooks/useScanScreen.ts uses this.

import { recognizeText } from '@infinitered/react-native-mlkit-text-recognition';
import { scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { mlKitToOcr } from '../lib/labelParser/fromMlKit';
import { rereadPrice } from './priceReread';
import { scanToForm, type LabelScan, type StripeBarcode } from '../lib/labelScan';
import { cameraMessage, type CameraAccess } from '../lib/scanner';
import type { LabelPhoto } from '../lib/cropBox';

// Wide enough for the small print on labels, small enough to read quickly
export const READ_WIDTH = 1600;

const READ_FAILED = "Couldn't read the photo. Please try again, or type the price in.";

// Barcodes in the stripes on the photo. Never in the way: no stripes, or any
// problem, just means the printed digits are used instead.
async function readStripes(uri: string): Promise<StripeBarcode[]> {
  try {
    const found = await scanFromURLAsync(uri, ['ean13', 'ean8', 'upc_a']);
    return found.map((b) => ({
      data: b.data,
      box: b.bounds ? { x: b.bounds.origin.x, y: b.bounds.origin.y, width: b.bounds.size.width, height: b.bounds.size.height } : null,
    }));
  } catch {
    return [];
  }
}

// photoUri: the photo as it was read (shrunk), for saving with the scan
export function useLabelScanner(store: string | null, onScanned: (scan: LabelScan, photoUri: string) => void) {
  const [, requestPermission] = useCameraPermissions();
  const [isOpen, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [access, setAccess] = useState<CameraAccess>('unknown');
  const [problem, setProblem] = useState<string | null>(null);

  const latest = useRef(onScanned);
  useEffect(() => {
    latest.current = onScanned;
  }, [onScanned]);

  const open = async () => {
    setProblem(null);
    try {
      const p = await requestPermission();
      if (p.granted) {
        setAccess('granted');
        setOpen(true);
      } else {
        setAccess(p.canAskAgain ? 'denied' : 'blocked');
      }
    } catch {
      setAccess('blocked');
    }
  };

  // Called by the camera screen with the photo it took
  const onPhoto = async (photo: LabelPhoto) => {
    if (!store) return;
    setOpen(false);
    setReading(true);
    try {
      // Only the part inside the box, no wider than READ_WIDTH
      let uri = photo.uri;
      let frame = { width: photo.width, height: photo.height };
      const width = photo.crop ? photo.crop.width : photo.width;
      if (photo.crop || width > READ_WIDTH) {
        const edit = ImageManipulator.manipulate(photo.uri);
        if (photo.crop) edit.crop(photo.crop);
        if (width > READ_WIDTH) edit.resize({ width: READ_WIDTH });
        const image = await edit.renderAsync();
        const saved = await image.saveAsync({ compress: 0.9, format: SaveFormat.JPEG });
        uri = saved.uri;
        frame = { width: saved.width, height: saved.height };
      }
      const result = await recognizeText(uri);
      const pieces = mlKitToOcr(result);
      const scan = scanToForm(pieces, store, frame, await readStripes(uri), await rereadPrice(uri, pieces, frame));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      latest.current(scan, uri);
    } catch {
      setProblem(READ_FAILED);
    } finally {
      setReading(false);
    }
  };

  return {
    isOpen,
    reading,
    // A problem reading the photo, or with camera access
    message: problem ?? cameraMessage(access),
    cameraBlocked: access === 'blocked',
    open,
    close: () => setOpen(false),
    onPhoto,
    openSettings: () => {
      Linking.openSettings().catch(() => {});
    },
  };
}
