/**
 * Victory Cup – Season 2: per-player photo framing for the arched portrait frame.
 *
 * Keyed by the player's stable photo key (the 8-hex id in /api/victory-cup/photos/<key>, derived from the
 * player's name and Drive file). If a sheet row's name or photo changes, its key changes and the player
 * simply falls back to the default framing — never to another player's settings.
 *
 * Values were measured from each original photo (face detection + manual review of every result):
 * - x, y: CSS object-position in % so the whole face sits inside the arch (default 50% 22%).
 * - zoom, ox, oy: only for full-length shots with a small face (and phone screenshots with black bars):
 *   a moderate scale (≤ 1.7) around the face centre (ox/oy, % of the frame), never stretching the image.
 * - thumb: square thumbnails (search, player list, auction lists) of photos where the face would be smaller
 *   than about a quarter of the thumbnail: position + zoom (≤ 3.2) around ox/oy that centre the face, measured
 *   with a face detector on every photo and reviewed by eye. The stage framing above is unaffected.
 * Photos not listed keep the default framing. The original Drive files are never modified.
 */
export interface PhotoCrop {
  x: number;
  y: number;
  zoom?: number;
  ox?: number;
  oy?: number;
}

export interface PhotoFraming extends PhotoCrop {
  /** Face-centred crop for square thumbnails; absent = thumbnails use the stage position without zoom. */
  thumb?: PhotoCrop;
}

export const VICTORY_PHOTO_FRAMING: Readonly<Record<string, PhotoFraming>> = {
  "5a955fd9": { x: 50, y: 40 }, // Amar Biswas
  "57ae64ae": { x: 50, y: 0, zoom: 1.64, ox: 52, oy: 41, thumb: { x: 50, y: 0, zoom: 3.2, ox: 53, oy: 43 } }, // Subham sethi
  "09a1636c": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 2.36, ox: 66, oy: 36 } }, // Sibaram Bisoi
  "bce20926": { x: 50, y: 60, thumb: { x: 50, y: 48, zoom: 2.49, ox: 40, oy: 50 } }, // Rohit Choudhury
  "6782e822": { x: 50, y: 0, zoom: 1.49, ox: 51, oy: 40, thumb: { x: 50, y: 0, zoom: 3.2, ox: 52, oy: 42 } }, // Rabi pollard
  "ec2cf790": { x: 50, y: 100, thumb: { x: 50, y: 85, zoom: 1.87, ox: 54, oy: 50 } }, // Kaushik
  "902d8526": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 1.59, ox: 51, oy: 0 } }, // Sangharsh Mishra
  "7a60e808": { x: 50, y: 0 }, // Kanha
  "b1b280e9": { x: 50, y: 44, zoom: 1.2, ox: 51, oy: 37 }, // Sanu
  "dc09e531": { x: 50, y: 84, thumb: { x: 50, y: 68, zoom: 3.01, ox: 58, oy: 50 } }, // Jitendra
  "e3f5223d": { x: 50, y: 60 }, // Tanaya Dutta
  "6d6b0b87": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 3.2, ox: 61, oy: 26 } }, // Bikash Badaik
  "46b79f3d": { x: 50, y: 96, thumb: { x: 50, y: 55, zoom: 2.35, ox: 51, oy: 50 } }, // Bishal
  "42abaf44": { x: 50, y: 56, thumb: { x: 50, y: 48, zoom: 1.71, ox: 43, oy: 50 } }, // Raj
  "c0f1e20e": { x: 50, y: 20, zoom: 1.6, ox: 48, oy: 43, thumb: { x: 50, y: 14, zoom: 3.2, ox: 47, oy: 50 } }, // Gudi degon
  "e85e0cfb": { x: 50, y: 18, zoom: 1.59, ox: 47, oy: 42, thumb: { x: 50, y: 2, zoom: 3.2, ox: 46, oy: 50 } }, // Anshu
  "a418ca50": { x: 50, y: 50, zoom: 1.7, ox: 47, oy: 42, thumb: { x: 50, y: 29, zoom: 3.2, ox: 46, oy: 50 } }, // Hapi
  "32654087": { x: 50, y: 52, thumb: { x: 50, y: 41, zoom: 2.3, ox: 35, oy: 50 } }, // Rajiv
  "2820dc28": { x: 50, y: 2 }, // Naitik Gupta
  "ccb10035": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 2.12, ox: 36, oy: 9 } }, // Bubu
  "cc2a99cf": { x: 50, y: 0 }, // Chiku ( Clutcher )
  "34ffd302": { x: 50, y: 0 }, // Md Sharfraj
  "62098e9b": { x: 50, y: 46, thumb: { x: 50, y: 23, zoom: 2.13, ox: 19, oy: 50 } }, // Pintu nanda
  "39b81db8": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 1.84, ox: 51, oy: 0 } }, // Suman
  "25278f61": { x: 50, y: 50, zoom: 1.1, ox: 51, oy: 47 }, // Bikash Chandra Pradhan
  "5495588c": { x: 50, y: 22, thumb: { x: 51, y: 50, zoom: 1.63, ox: 50, oy: 0 } }, // Ayushman
  "c487edd2": { x: 50, y: 36 }, // K Rahul
  "57af4050": { x: 50, y: 56, zoom: 1.48, ox: 41, oy: 55, thumb: { x: 50, y: 60, zoom: 3.2, ox: 37, oy: 50 } }, // Jagan
  "b95d9528": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 1.6, ox: 77, oy: 0 } }, // Naba
  "3c3d3606": { x: 50, y: 48, thumb: { x: 50, y: 23, zoom: 2.49, ox: 82, oy: 50 } }, // Kunal
  "fe13b249": { x: 50, y: 46, thumb: { x: 50, y: 34, zoom: 2.22, ox: 89, oy: 50 } }, // Jubraj dipu (ghasi)
  "118bb61e": { x: 50, y: 56, zoom: 1.7, ox: 48, oy: 42, thumb: { x: 50, y: 27, zoom: 3.2, ox: 47, oy: 50 } }, // Anil Oram
  "721aa693": { x: 50, y: 22, zoom: 1.7, ox: 57, oy: 39, thumb: { x: 50, y: 0, zoom: 3.2, ox: 60, oy: 40 } }, // Smruti Das(Chintu)
  "da4ac74e": { x: 50, y: 100, thumb: { x: 50, y: 71, zoom: 2.48, ox: 41, oy: 50 } }, // Kalu
  "28bca25c": { x: 50, y: 100 }, // Fuku
  "183348e6": { x: 50, y: 56 }, // Jueal
  "2035d916": { x: 50, y: 0 }, // Goldy
  "fe100a91": { x: 50, y: 0 }, // Abhishek Kalet
  "2658ec83": { x: 50, y: 0 }, // Ayush
  "cea08714": { x: 50, y: 50, thumb: { x: 50, y: 39, zoom: 2.49, ox: 53, oy: 50 } }, // Ranjit Buka
  "57a1172f": { x: 50, y: 0, zoom: 1.52, ox: 37, oy: 34, thumb: { x: 50, y: 0, zoom: 3.2, ox: 31, oy: 32 } }, // Arun Thapa
  "fb139324": { x: 50, y: 100, zoom: 1.7, ox: 52, oy: 45, thumb: { x: 50, y: 20, zoom: 3.2, ox: 51, oy: 50 } }, // Batika
  "e05a0d81": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 1.75, ox: 66, oy: 19 } }, // Akhil
  "e17b3b1c": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 2.86, ox: 54, oy: 21 } }, // Shekhar
  "89c656ed": { x: 0, y: 22, thumb: { x: 0, y: 50, zoom: 2.3, ox: 37, oy: 0 } }, // Monu
  "8c851706": { x: 50, y: 46, thumb: { x: 50, y: 37, zoom: 1.99, ox: 48, oy: 50 } }, // Balia
  "859ba630": { x: 50, y: 16 }, // Papu
  "9650f68a": { x: 50, y: 0 }, // Chandan
  "6debf8a6": { x: 50, y: 38 }, // Fertilizer Sankar
  "05b8fa50": { x: 50, y: 100, thumb: { x: 50, y: 100, zoom: 2.35, ox: 37, oy: 50 } }, // Soumya (gudu)
  "de9022ad": { x: 50, y: 0, zoom: 1.5, ox: 49, oy: 36, thumb: { x: 50, y: 0, zoom: 3.2, ox: 49, oy: 35 } }, // Muni Ram ( Rabada )
  "88bb9d97": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 1.92, ox: 46, oy: 0 } }, // Rupesh Das
  "474271af": { x: 50, y: 58, zoom: 1.7, ox: 46, oy: 42, thumb: { x: 50, y: 29, zoom: 3.2, ox: 44, oy: 50 } }, // Santosh Sahu
  "85360d6c": { x: 50, y: 50 }, // Sandeep Lenka
  "d4de8bf4": { x: 50, y: 100 }, // Priyabrata jena
  "3ee4a720": { x: 50, y: 0 }, // Rahul
  "7521de8a": { x: 50, y: 14, thumb: { x: 50, y: 7, zoom: 2.81, ox: 73, oy: 50 } }, // Bikash W
  "53e7c3c1": { x: 50, y: 72, thumb: { x: 50, y: 64, zoom: 2.22, ox: 66, oy: 50 } }, // Satish Nag
  "16beb4a2": { x: 100, y: 22 }, // Karniel Behera(Pintu)
  "97df5722": { x: 50, y: 14 }, // Jagan
  "c881d3ee": { x: 40, y: 22, thumb: { x: 50, y: 50, zoom: 2.13, ox: 48, oy: 0 } }, // Birju
  "cde22b10": { x: 62, y: 22, thumb: { x: 65, y: 50, zoom: 2.74, ox: 50, oy: 63 } }, // Bana
  "e1100904": { x: 50, y: 50, thumb: { x: 50, y: 12, zoom: 1.56, ox: 87, oy: 50 } }, // Dipu RH colony
  "d5bb5c71": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 3.11, ox: 50, oy: 9 } }, // Rahul Tira
  "4f5c3fd3": { x: 50, y: 42 }, // Suman Sekhar Das
  "81459c34": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 2.62, ox: 53, oy: 20 } }, // Vivek Thakur
  "e08b3890": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 2.83, ox: 57, oy: 20 } }, // Vicky yadav
  "7a567c2f": { x: 50, y: 0, thumb: { x: 50, y: 0, zoom: 3.06, ox: 48, oy: 17 } }, // Deepak(DC)
  "7bc1b649": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.21, ox: 60, oy: 0 } }, // Bikas Yadav
  "dcd918cc": { x: 48, y: 22, thumb: { x: 50, y: 0, zoom: 1.56, ox: 49, oy: 0 } }, // Shankar(Deogaon)
  // Default stage framing; face-centred thumbnail only:
  "4bdaccd9": { x: 50, y: 22, thumb: { x: 50, y: 18, zoom: 2.4, ox: 59, oy: 50 } }, // Kuna
  "1913a006": { x: 50, y: 22, thumb: { x: 50, y: 11, zoom: 2.51, ox: 62, oy: 50 } }, // Sashanka Behera
  "5a7d9767": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.68, ox: 40, oy: 46 } }, // Pintu
  "3229affc": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.65, ox: 44, oy: 31 } }, // Gurmit
  "9b3b3459": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.3, ox: 45, oy: 44 } }, // Ayush
  "1fb01660": { x: 50, y: 22, thumb: { x: 56, y: 50, zoom: 3.2, ox: 50, oy: 49 } }, // Anshuman Sahoo
  "f4110975": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 1.81, ox: 30, oy: 42 } }, // Debasish Parida
  "629521ca": { x: 50, y: 22, thumb: { x: 50, y: 8, zoom: 3.11, ox: 54, oy: 50 } }, // Rohit maity
  "b88b053d": { x: 50, y: 22, thumb: { x: 50, y: 4, zoom: 2.17, ox: 34, oy: 50 } }, // Sidhart
  "7cd462d3": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.32, ox: 67, oy: 45 } }, // Suraj sethi
  "4c62d3b5": { x: 50, y: 22, thumb: { x: 50, y: 14, zoom: 2.58, ox: 49, oy: 50 } }, // Mukul yadav
  "d23e522e": { x: 50, y: 22, thumb: { x: 50, y: 2, zoom: 1.6, ox: 31, oy: 50 } }, // Aday
  "5cf92006": { x: 50, y: 22, thumb: { x: 50, y: 6, zoom: 2.79, ox: 60, oy: 50 } }, // Amit Jena
  "7a355f42": { x: 50, y: 22, thumb: { x: 50, y: 26, zoom: 3.14, ox: 47, oy: 50 } }, // Ankit
  "7d525c45": { x: 50, y: 22, thumb: { x: 50, y: 27, zoom: 1.64, ox: 38, oy: 50 } }, // Ashish thapa
  "92e659b1": { x: 50, y: 22, thumb: { x: 50, y: 28, zoom: 2.31, ox: 56, oy: 50 } }, // Anshu singh
  "347c742b": { x: 50, y: 22, thumb: { x: 50, y: 50, zoom: 2.8, ox: 60, oy: 18 } }, // Ranjan Moharana
  "34c82bf6": { x: 50, y: 22, thumb: { x: 50, y: 11, zoom: 1.72, ox: 42, oy: 50 } }, // Priti
  "99012e31": { x: 50, y: 22, thumb: { x: 50, y: 0, zoom: 2.22, ox: 43, oy: 37 } }, // Subham das
  "e9f68ea2": { x: 50, y: 22, thumb: { x: 50, y: 44, zoom: 1.66, ox: 60, oy: 50 } }, // Kabir Mama
  "d0d97503": { x: 50, y: 22, thumb: { x: 50, y: 27, zoom: 2.37, ox: 42, oy: 50 } }, // Ranak RH COLONY
};
