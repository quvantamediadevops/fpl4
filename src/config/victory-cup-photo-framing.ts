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
 * Photos not listed keep the default framing. The original Drive files are never modified.
 */
export interface PhotoFraming {
  x: number;
  y: number;
  zoom?: number;
  ox?: number;
  oy?: number;
}

export const VICTORY_PHOTO_FRAMING: Readonly<Record<string, PhotoFraming>> = {
  "5a955fd9": { x: 50, y: 40 }, // Amar Biswas
  "57ae64ae": { x: 50, y: 0, zoom: 1.64, ox: 52, oy: 41 }, // Subham sethi
  "09a1636c": { x: 50, y: 0 }, // Sibaram Bisoi
  "bce20926": { x: 50, y: 60 }, // Rohit Choudhury
  "6782e822": { x: 50, y: 0, zoom: 1.49, ox: 51, oy: 40 }, // Rabi pollard
  "ec2cf790": { x: 50, y: 100 }, // Kaushik
  "902d8526": { x: 50, y: 0 }, // Sangharsh Mishra
  "7a60e808": { x: 50, y: 0 }, // Kanha
  "b1b280e9": { x: 50, y: 44, zoom: 1.2, ox: 51, oy: 37 }, // Sanu
  "dc09e531": { x: 50, y: 84 }, // Jitendra
  "e3f5223d": { x: 50, y: 60 }, // Tanaya Dutta
  "6d6b0b87": { x: 50, y: 0 }, // Bikash Badaik
  "46b79f3d": { x: 50, y: 96 }, // Bishal
  "42abaf44": { x: 50, y: 56 }, // Raj
  "c0f1e20e": { x: 50, y: 20, zoom: 1.6, ox: 48, oy: 43 }, // Gudi degon
  "e85e0cfb": { x: 50, y: 18, zoom: 1.59, ox: 47, oy: 42 }, // Anshu
  "a418ca50": { x: 50, y: 50, zoom: 1.7, ox: 47, oy: 42 }, // Hapi
  "32654087": { x: 50, y: 52 }, // Rajiv
  "2820dc28": { x: 50, y: 2 }, // Naitik Gupta
  "ccb10035": { x: 50, y: 0 }, // Bubu
  "cc2a99cf": { x: 50, y: 0 }, // Chiku ( Clutcher )
  "34ffd302": { x: 50, y: 0 }, // Md Sharfraj
  "62098e9b": { x: 50, y: 46 }, // Pintu nanda
  "39b81db8": { x: 50, y: 0 }, // Suman
  "25278f61": { x: 50, y: 50, zoom: 1.1, ox: 51, oy: 47 }, // Bikash Chandra Pradhan
  "5495588c": { x: 50, y: 22 }, // Ayushman
  "c487edd2": { x: 50, y: 36 }, // K Rahul
  "57af4050": { x: 50, y: 56, zoom: 1.48, ox: 41, oy: 55 }, // Jagan
  "b95d9528": { x: 50, y: 0 }, // Naba
  "3c3d3606": { x: 50, y: 48 }, // Kunal
  "fe13b249": { x: 50, y: 46 }, // Jubraj dipu (ghasi)
  "118bb61e": { x: 50, y: 56, zoom: 1.7, ox: 48, oy: 42 }, // Anil Oram
  "721aa693": { x: 50, y: 22, zoom: 1.7, ox: 57, oy: 39 }, // Smruti Das(Chintu)
  "da4ac74e": { x: 50, y: 100 }, // Kalu
  "28bca25c": { x: 50, y: 100 }, // Fuku
  "183348e6": { x: 50, y: 56 }, // Jueal
  "2035d916": { x: 50, y: 0 }, // Goldy
  "fe100a91": { x: 50, y: 0 }, // Abhishek Kalet
  "2658ec83": { x: 50, y: 0 }, // Ayush
  "cea08714": { x: 50, y: 50 }, // Ranjit Buka
  "57a1172f": { x: 50, y: 0, zoom: 1.52, ox: 37, oy: 34 }, // Arun Thapa
  "fb139324": { x: 50, y: 100, zoom: 1.7, ox: 52, oy: 45 }, // Batika
  "e05a0d81": { x: 50, y: 0 }, // Akhil
  "e17b3b1c": { x: 50, y: 0 }, // Shekhar
  "89c656ed": { x: 0, y: 22 }, // Monu
  "8c851706": { x: 50, y: 46 }, // Balia
  "859ba630": { x: 50, y: 16 }, // Papu
  "9650f68a": { x: 50, y: 0 }, // Chandan
  "6debf8a6": { x: 50, y: 38 }, // Fertilizer Sankar
  "05b8fa50": { x: 50, y: 100 }, // Soumya (gudu)
  "de9022ad": { x: 50, y: 0, zoom: 1.5, ox: 49, oy: 36 }, // Muni Ram ( Rabada )
  "88bb9d97": { x: 50, y: 0 }, // Rupesh Das
  "474271af": { x: 50, y: 58, zoom: 1.7, ox: 46, oy: 42 }, // Santosh Sahu
  "85360d6c": { x: 50, y: 50 }, // Sandeep Lenka
  "d4de8bf4": { x: 50, y: 100 }, // Priyabrata jena
  "3ee4a720": { x: 50, y: 0 }, // Rahul
  "7521de8a": { x: 50, y: 14 }, // Bikash W
  "53e7c3c1": { x: 50, y: 72 }, // Satish Nag
  "16beb4a2": { x: 100, y: 22 }, // Karniel Behera(Pintu)
  "97df5722": { x: 50, y: 14 }, // Jagan
  "c881d3ee": { x: 40, y: 22 }, // Birju
  "cde22b10": { x: 62, y: 22 }, // Bana
  "e1100904": { x: 50, y: 50 }, // Dipu RH colony
  "d5bb5c71": { x: 50, y: 0 }, // Rahul Tira
  "4f5c3fd3": { x: 50, y: 42 }, // Suman Sekhar Das
  "81459c34": { x: 50, y: 0 }, // Vivek Thakur
  "e08b3890": { x: 50, y: 0 }, // Vicky yadav
  "7a567c2f": { x: 50, y: 0 }, // Deepak(DC)
  "7bc1b649": { x: 50, y: 22 }, // Bikas Yadav
  "dcd918cc": { x: 48, y: 22 }, // Shankar(Deogaon)
};
