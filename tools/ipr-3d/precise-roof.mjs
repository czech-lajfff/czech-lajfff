import { repairSkin } from './repair-skin.mjs';
import { compactIprBlock } from './compact-block.mjs';
// Listy 56-1, 57-1 a 58-1, datový podklad © IPR Praha (CC BY 4.0).
// Obrysy a vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile, IPR3_QUANTIZATION } from '../../src/data/ipr3dCodec.mjs';
import { COLUMN_VERSION, PRECISE_MAGIC, PRECISE_VERSION, PRECISE_XZ, preciseSlots } from '../../src/data/iprPreciseRoof.mjs';
import { ByteWriter, TILE_SIZE, tileFile } from '../../src/data/worldCodec.mjs';
import { asPolygon, cross } from './geometry.mjs';
import { reorder } from './compact-ipr.mjs';
import { coverage } from './roof-overlap.mjs';

const proofs = new Map([
  [4532, {
    osm: 31617385, ipr: 75139, sheet: '57-1', units: 1000,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: '7a0a664a99091097826d8baa2f0d5082a317efa06f53d290b7e15324d613a025',
    repaired: 'bbd792c2e47308eed2b61bb81c97770b0b690697d154cf02c081ea29eea3fe5e',
    decoded: 'b27c9dd5e484dbc8857d48b7e9a8360da0c14107daa967f5242168fa379b9363',
  }],
  [4533, {
    osm: 31617386, ipr: 75153, sheet: '57-1', units: 1250,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: 'd576015b0dd3aad757725b5c3ef1c1b623b7193cd3fff06d2f08d3ad03d60f97',
    repaired: '41f834052ea23cb79e86e03d25d0d719943543542124c3c591383dba7d80c1e2',
    decoded: '11671c239aa158a07f1671ea65f4b39af03689b0fb48c6e75e8d4b21904e78b4',
  }],
  [4534, {
    osm: 86178, ipr: 75414, sheet: '57-1', units: 1000,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: '49b774dd93c9ae64a85cbcbac974786b9e5344172d19ce9061b5083fd8c7e884',
    repaired: '9dfb3b19471cc9ac9e9e3c2846f29a86af30f7ab15e3f86f2bc9c3dca2e144c8',
    decoded: '4f756c250718c776de53a41597d1fe9fcb5bb5cfe05c24b51e38380cda725686',
  }],
  [4535, {
    osm: 628001627, ipr: 70184, sheet: '57-1', units: 1000,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: 'ffee8dabf72a34dd9d9318cd6870982354b2b9312b6617601634a34e88a3837d',
    repaired: '41be11504bda504ef0a38807c5f192c3ab2ce498baacb1d30c9f5b51ca4c14e8',
    decoded: '8fef057d1ec2253afe57c34d68cd64c1350b8c9807b2a1303d5f8e5fbbee26d0',
  }],
  [4384, {
    osm: 182783342, ipr: 77694, sheet: '57-1', units: 1000,
    world: 'b37401d378745a1a933072e5919f8ef84a5a06c48ada11ad50e5d62c2e20bb02',
    source: 'd6c5c8538cd4ba4bf4c1a4dca1d3f138fc293adaae7c849947572d65543fc033',
    repaired: 'ad67424aaa6e8f4ec7fdddbc7e4e25f24b1d2699e2a73e9f1dd68371ad46cb60',
    decoded: 'f16e848361e78918c5c5d5bb3d5e4a641c116370b455445acd749212abc4c04f',
  }],
  [4383, {
    osm: 511467471, ipr: 71932, sheet: '57-1', units: 1000,
    world: 'b37401d378745a1a933072e5919f8ef84a5a06c48ada11ad50e5d62c2e20bb02',
    source: '38bec62c4bf876e0e4c8bb9c49d812f1483aae6e93d7abbef815ec3c5ce00d75',
    repaired: '6ca3b97fb192d268a5e8ffb06c5eab3f138712fb88716af623873096033bb0f2',
    decoded: '035b4c4710095057566e96ad4341aeddb577c8ef6bc63ec2288a9ebbf0103f5e',
  }],
  [2516, {
    osm: 173673234, ipr: 82914, sheet: '56-1', units: 1000,
    world: 'd3267e6a098142cd2f7b64fa70ac220f097828384b75656ef36bbdf5d6d97abd',
    source: '887e57dcc23da00709daf7c27bb8fdfe9a72454cd45705b80bc1ecad146a9c0b',
    repaired: '1eace79cee54fb4de19196693ce0e2fe5edb42a915d5e5ae0edef0361f010d4d',
    decoded: 'abae03721315b8e2971af3cc9a9e8de7e9ef3d5c40de0c1608f7918db51c4571',
  }],
  [2386, {
    osm: 36733875, ipr: 77909, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'da9ce9fdefd8097d02a7d80482fce946c644c1e988bacfee352dfef7d9bbbbb9',
    repaired: '6963b1fa1d9c60eccfee5300c64198410b1474fd62c09831d6f5cd83cab3aded',
    decoded: '30d4aabae594266cdef540a7eb512c2a479f6081e1d447fe44beffb333d563c4',
  }],
  [2387, {
    osm: 2390721, ipr: 76527, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'ec5a7d22f0ac475738afca44f6b71f2c4621e3666cfcb5978777f9a737e76918',
    repaired: 'bb61cd75ca88d91ca622da2918ac9e11d1aed9ac6a597bb03320797c5e37a4bd',
    decoded: 'c73639b6a5095bb017a5d468707e84176d0bd5fa09822a74044d27749eb7d846',
  }],
  [1323, {
    osm: 30093859, ipr: 86150, sheet: '56-1', units: 1000,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: '745b33483925fac031658bfe7cf2ff0a58d22151bf1eaec266c11030ad7ddeb2',
    repaired: '4c1ca8fcca63a9ff2dc99c9678f2fa0b63aae2537c195ba208d69523255930f9',
    decoded: '6b0f6e3c9aefbc32525ff495595a4c803e8a3318ba4a159bfb167191c96ab67a',
  }],
  [1441, {
    osm: 31777547, ipr: 94381, sheet: '56-1', units: 1000,
    world: '9e14539b2338c8d2098808bc94386f6ec344a9d6791de2a8c6e722f1104e6302',
    source: '186beb3344f55958c8a6b165d8bf94a58bfb7bc5c5b4a857df79bc8d1242725b',
    repaired: '2e439c66b7a72403d772a13dfe6ace95bfcd899187c3a5b9c4931085e0ebb2c5',
    decoded: 'bed80d2570b96753a5ff441a12a13e95aa1005d56cb06ca4ea573428cc26291d',
  }],
  [1442, {
    osm: 31777549, ipr: 94574, sheet: '56-1', units: 1000,
    world: '9e14539b2338c8d2098808bc94386f6ec344a9d6791de2a8c6e722f1104e6302',
    source: '4b7049a53478abc86d43c38ab8208a0336f4dafc79a2acf0d71855e60ce85c4e',
    repaired: 'bfd1a3bcbb295847b345f244399b3176a9bc436678ad00bf0711cda09d0c2d24',
    decoded: '7d7e1852a875caccff1e6c50662269e0bd46fb3590a6198c6b12d1fa32d52068',
  }],
  [3074, {
    osm: 520045816, ipr: 73719, sheet: '56-1', units: 1000,
    world: '093f7a2ec9ab1d219cafb3e57c83bf185345ed32885bd2fe564cadfa4f28b060',
    source: '3d303dcb9698d0553eddceef2510d224e6418acdcecc5149ac40a7618fdbcea9',
    repaired: 'a835c3b44ed0e9bb1e554131d7a28110b3f6f044b6f99206749c0ad472ad2237',
    decoded: '1c0053bda86aadc749c7c92a0e25b65050fb5ba79c2a3e60df59d786fae3a759',
  }],
  [2695, {
    osm: 30761534, ipr: 84354, sheet: '56-1', units: 1000,
    world: 'e0d9a7f3cf8f60362c746d1355a0bf08cda53ee8e8095e8ac15ea86087ecd9fb',
    source: '513d1ace74bdc3676ebd3b9a11fea649bf80071435e7e74c928ab49972ccb81c',
    repaired: '9b230ac2663ccf2d13a2159be7c45b648bf8e8cbe8b9bb1703a94367f0d2fd70',
    decoded: '9cb996242a94c49bc20a8c05a065819d26b5def3006799317722cf9161044b95',
  }],
  [2696, {
    osm: 30761535, ipr: 84530, sheet: '56-1', units: 1000,
    world: 'e0d9a7f3cf8f60362c746d1355a0bf08cda53ee8e8095e8ac15ea86087ecd9fb',
    source: 'b7a68d7155f0c8b41258a0952cd8a66042bfa39c380085824f8d7fadd8489efa',
    repaired: '280649691a654d9bac97e13f9af28ecfee18b07344b370aaba5b5d8fc0377b5a',
    decoded: 'abd6ebde90d2edaa44d5a712c61980f12172a7804215bcb325384cd0e757ed12',
  }],
  [4531, {
    osm: 86198, ipr: 75173, sheet: '57-1', units: 2500,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: '02844add293716cafb5f333e9c8031dc2f40438053ec232c16254452c0e9f626',
    decoded: '8c32c01a8bf9dcd0947f726f7035dfed79046437d7b40cb8273240e9c27f3e58',
  }],
  [2380, {
    osm: 2390722, ipr: 76806, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '9dd013eff8d50a95e436239b90aacea88df2515894e130786404d4d389383235',
    decoded: '487ee3b113b54920d4f9d04fbbde2fb42368313c60c2ee49fcd4194d88c86ba7',
  }],
  [2381, {
    osm: 36733869, ipr: 77036, sheet: '56-1', units: 625,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '33229a8575225cbccc877d1159e912e134b53f13e0e7466a81985611ad3b5c41',
    decoded: '5aa5245f544a8a58713932c79d65f965a89d9c89e4595a9ed67dbe4711b35eab',
  }],
  [2382, {
    osm: 36733872, ipr: 77545, sheet: '56-1', units: 1250,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '5274756c7a7b51bedf14ab336aeef7e805a642640c3266ae389d9b1ba468abf2',
    decoded: '005774271d705ee4617d52101463aee5eec7a1fce2e0efe0ea9f59ab578e3c2f',
  }],
  [2383, {
    osm: 179172291, ipr: 77074, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'c8cddbcd5ce84e3781191f19de529d5e0b9390c4bcf7eb22e908ac8109e08fba',
    decoded: 'cbfceafdf7513aa469079af258d6333b3e8ae2e24cbed2775f7b6e87c6139cda',
  }],
  [2384, {
    osm: 179172304, ipr: 77319, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '7c449ff417d10a697cf315e8fb6adf2c6ed03ebe824e1d61586f2a54b7a58512',
    decoded: '6c464d6b76670fc88d8f8dac17f964d304e582930b7974ffb1bd68b55bf10042',
  }],
  [2385, {
    osm: 179172311, ipr: 77400, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'd2e84dcd03cce1a2efe3ec8b54166220af6722673a040bf1fc587cc0bb5f20a5',
    decoded: '5da4c72fc854a70be7cf4de94f439ccf1cc992f1ba32702fd7dc73057e93fba5',
  }],
  [1320, {
    osm: 27124730, ipr: 82837, sheet: '56-1', units: 625,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: 'ed232bc5655df915bc7abfcc8bf47cd282ba0d7fc76dd6c5b63edbaeefe41917',
    decoded: '7f3963b6b89182723b368cf5ebac2c70a1c7220c1fd0845d46395fe4cbaa9094',
  }],
  [1321, {
    osm: 30001434, ipr: 228459, sheet: '56-1', units: 1250,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: '1b78e3b1c17aa738406d1b6f45678e168b7d6035386a081ea4a8e70bef807f49',
    decoded: '2862f8fde928a07644e6ae3dffdb3c2d395a5ef1a9e1eef6104c4ef6f696ef8f',
  }],
  [1322, {
    osm: 30763914, ipr: 83009, sheet: '56-1', units: 1000,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: '177afa37d1b5868f6447bdfd5a02617e644e92c5a3a5cf960e240e3f1acd3034',
    decoded: 'f37c07dd019ea9ef73c439a1e2b9044ce27b8e5b476feedd56f439b1c6788722',
  }],
  [1229, {
    osm: 4265932, ipr: 93213, sheet: '57-1', units: 625,
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: 'b897906716f0cc8c0953b9369c69f8db150195670012a1c121e08b9a6f05ce22',
    decoded: '6e514f142324fa927c5ed0a8982296f6e9cdd45eeba03f4570858464877bb435',
  }],
  [1230, {
    osm: 27851035, ipr: 89931, sheet: '56-1', units: 1000,
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: '5afbb93e8fc88eba45eb7cbd20eb35f40a61c795ad5cd1ce25cdf9441e4a9104',
    decoded: '3531d8ad5f4bc11647801a1e8e1fd992312912017cc0aab5750bff170f022b0d',
  }],
  [1231, {
    osm: 27909228, ipr: 90925, sheet: '57-1', units: 1250,
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: 'c01d32b42455d1e61efc0209694f2fbe41186880c34ef15eb79fa8e96933a1d7',
    decoded: '111c03cf52cb46aa60447a96c1a0f0077585ca6b66b51dc9ad83498465fe35ee',
  }],
  [4530, {
    osm: 295828, ipr: 70997, sheet: '57-1', units: 2000,
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: '4ca77c208c91adce04a1c782daf69da20d2f7c19b6ca5d4c4b9ab68ea3eb39b5',
    decoded: '8cf8b125e35ed9015d2ddf9ef7b55e7ca90b5faf44caa61020e72047007ed86e',
  }],
  [4382, {
    osm: 28269723, ipr: 72883, sheet: '57-1', units: 1000,
    world: 'b37401d378745a1a933072e5919f8ef84a5a06c48ada11ad50e5d62c2e20bb02',
    source: '964d0d4446447c09b59abf3b62fa630ed46fe72a89cbc9ba1f45dfde29ecd8fd',
    decoded: '401e6964c63e9ff10bdf30aca9ef0174d7edd469ff512a3172c59d776880e12a',
  }],
  [4029, {
    osm: 518304500, ipr: 80723, sheet: '57-1', units: 1000,
    world: '2a2a3af599602222df7caac8ec17799b890791d9ae9c12c271d769515d0de67f',
    source: '62e924d913194a648cf5d34e1c208520f2faa283c7014799b682d61859db39c6',
    decoded: '2752cfe36bfb7a72bca16091ac50716e8973148a7ceed8c4d123b3c159dfd9f5',
  }],
  [4127, {
    osm: 68821, ipr: 81392, sheet: '57-1', units: 1000,
    world: '71390e55051740eb2f499ed45f69758e3e975eca03d659116797f83fc13e0238',
    source: '38279c7201e1d7c01fde1cd3385d9786423f570842eb938167655f568977e967',
    decoded: '3ed852924c9389872e48ef594d081117bd66220e485f5ca3edd617731db8db7b',
  }],
  [4128, {
    osm: 36975855, ipr: 86725, sheet: '57-1', units: 1250,
    world: '71390e55051740eb2f499ed45f69758e3e975eca03d659116797f83fc13e0238',
    source: '2c7f01aa2493d9b1f74e241da5d743d573c2c01d1c6c0d7990c99d6a1347e7c2',
    decoded: 'df99048920def40b42cb4e3d9381166c8bb0e3e113facf370789df9303c055d6',
  }],
  [2515, {
    osm: 128154, ipr: 80997, sheet: '57-1', units: 2000,
    world: 'd3267e6a098142cd2f7b64fa70ac220f097828384b75656ef36bbdf5d6d97abd',
    source: '66753a2a6f60c778415f13f5c5bb8c882e8403f6cdaacb4de8886322299b0827',
    decoded: 'de1fb6b074d7a8f883083ad59c0c04fa500a23b332e5883b00553e2dd4be6d16',
  }],
  [1227, {
    osm: 4265917, ipr: 93874, sheet: '57-1', units: 1000,
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: 'f117aed269f7b29fdd4e24b7db82721ef2a438742bdda80162c9bb5e243eb30e',
    decoded: '85925d92c3601e1fec61c7fd847cc675ab39ebae67ee7f43e7596280f8aee0eb',
  }],
  [1228, {
    osm: 30158147, ipr: 93588, sheet: '57-1', units: 1250,
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: '771ff846708989f999af217cff3c61d50a9017b9a97838983de5511aece34a49',
    decoded: '05109fead5cd1262c5d5286102898e07b94b1efa190ce154534c154efed013a2',
  }],
  [2376, {
    osm: 161618, ipr: 79467, sheet: '56-1', units: 2000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '8e5585290523d19805e64505914b797bd04970ff36725ed221250f131f14ae7e',
    decoded: '2269be816b9bff20b97163a375ff24fef72776d7c930d02cb77b68d410fc60b0',
  }],
  [2377, {
    osm: 35329658, ipr: 76305, sheet: '56-1', units: 1250,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '8ff1b2706a5d5b1b62f03d54311c6c0c7a2039f0c04b8437f562445c0d39541b',
    decoded: '15a7daab11df80ff6b84d21120e243b449428e751c1d490d12e36e15e3a56efb',
  }],
  [2378, {
    osm: 36733867, ipr: 76661, sheet: '56-1', units: 125,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'a6f9325a5ff9d1efa99b19d63f81a2f00673c0c0eef13679b3f142bf8c777a88',
    decoded: '18f8848494d00b3a811eb36488e5295ef9f5b3d840fd11ec679add3094d7299c',
  }],
  [2379, {
    osm: 179172303, ipr: 76728, sheet: '56-1', units: 1000,
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'f8cbee85c27ade34f1e884f27e7a80462b0c9353e5639ff2abefb1bb88d3aa5c',
    decoded: '5955dddfdae72d02fce64ef0f8474f23695edc916b783cb43dda112e0d6c68d2',
  }],
  [1315, {
    osm: 5322093, ipr: 87440, sheet: '56-1', units: 1000,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: 'c78874d29ef6e1125473180e4ed7da59bc3bba32b8ae6289cbadf861bfedeb9b',
    decoded: '1cfb0cae1005633bef1fac4cf3dcf0becc03bfc4f217d39bc9c851ec31bc0f55',
  }],
  [1316, {
    osm: 27124758, ipr: 83956, sheet: '56-1', units: 1250,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: 'b934188f9268cba5ff146f9169dca8b7ea603aa97241eb58e1d3c9dad6e17770',
    decoded: '38abb6db35afc744512357ae11da366821e9dddab17bb9af22dbe7fe1de774a7',
  }],
  [1317, {
    osm: 27627769, ipr: 85370, sheet: '56-1', units: 1250,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: '8686048965bc299e567db11b8b772e84f8d68c60b3fcfe530741929da5ad33e5',
    decoded: '39080fd042b2bdea535f4207b213f5f68dfb16c9fd999489c21b00689529ab91',
  }],
  [1318, {
    osm: 30763913, ipr: 82802, sheet: '56-1', units: 1250,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: '0f2fa80a940f1e7f108878919edb3538a8fe4d3f43ed381ed199aeac0ac70c38',
    decoded: 'ccaf4251871ae399924952a660ea7c9212d64218fc8953dd10f9f894cce9a7b6',
  }],
  [1319, {
    osm: 274501590, ipr: 83326, sheet: '56-1', units: 1000,
    world: '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4',
    source: 'bb9a35fee3ca7a27a79ec20a3e5ce03ead341ecd6ab44fa98cfe70d42f2c51c1',
    decoded: '6a5801173220dd728491fcac974b756d9318e1df9ea01b19ddcbe0fd0b0d7b74',
  }],
  [1440, {
    osm: 31777121, ipr: 90834, sheet: '56-1', units: 625,
    world: '9e14539b2338c8d2098808bc94386f6ec344a9d6791de2a8c6e722f1104e6302',
    source: 'c8b89c4ade0f92441b21db9cc8a066d1350fba42f50e9ece505f82af3ae91e57',
    decoded: 'e8abf2ddb76e20b755a3eca864f5f70987791140a21211fb0f06a1ddf074c32d',
  }],
  [2514, {
    osm: 173673188, ipr: 84960, sheet: '57-1',
    world: 'd3267e6a098142cd2f7b64fa70ac220f097828384b75656ef36bbdf5d6d97abd',
    source: '54f09152c1331d1efed5d6f73745bdd3ace316c6f3c7cb855233459c6e01cb42',
    decoded: 'f1a96a684c9733e3248a38d3e1f25661638e9cccba6a321f79749aa4589585cd',
  }],
  [2694, {
    osm: 30761523, ipr: 83103, sheet: '56-1',
    world: 'e0d9a7f3cf8f60362c746d1355a0bf08cda53ee8e8095e8ac15ea86087ecd9fb',
    source: 'a5a9ec44ff9d346edf30801a6cd8283a60b4f78e8dd7725092712ff4ad7a8ada',
    decoded: 'baf484217dc24c62e749ee1d932b1c7b261411ebf50c9c8f58a6639e76fa3b09',
  }],
  [2366, {
    osm: 36737342, ipr: 78273, sheet: '56-1',
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: '909470e2700755c7ad9c8541f025482ed86b40a303eab196bc310682519946af',
    decoded: '0251ebdad2a36731959b61f6abcef0df288d2e391318c50e0713bdda385b4804',
  }],
  [2367, {
    osm: 179164000, ipr: 76139, sheet: '56-1',
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'd6b47bac43acde7d46e4c9dfbc4ac4e6d0630fa35f3c2a96fe7404fa06780164',
    decoded: 'c225ed8d0f2fc2351981df1a4daa3a6302697c1511c53f170cc5ec808142a170',
  }],
  [2368, {
    osm: 179176537, ipr: 74004, sheet: '56-1',
    world: 'ab8402d3e86c499239f10c3e802c213d52d4efd848489bd91d4daeccdb674d92',
    source: 'b2e2caf05bb92d5f2a9674bce06b4b9e8d42a34dfa750509b8d718749c06e9ce',
    decoded: 'fbc3933dc9d75187315b8c5f8d11580e821ee06015cd2f23ff0e3014ea8bc1d3',
  }],
  [1437, {
    osm: 31777538, ipr: 93092, sheet: '56-1',
    world: '9e14539b2338c8d2098808bc94386f6ec344a9d6791de2a8c6e722f1104e6302',
    source: '6b2af1c05b60d5850c73b8caf02ba63cfabf40daa387fdd76bf61901338cbe2b',
    decoded: '0021138179a55c10cd4e32f9cc5e45f4943dc6712797cd5cbb311fc2c2ac186b',
  }],
  [801, {
    osm: 559155098, ipr: 73126, sheet: '58-1',
    world: '59c9839bcfb5bb250e3c8ef43e231dbbd23c02131a8c600b2486aeb277a8d33a',
    source: 'aa9536a7d5f5b97cf4095ee11b0116cbe2d088da89b8bcc6496d707d99300a14',
    decoded: '85993353cd99976db0203d7f56979620251ff8410b76056fcbf89bfe36ff49cd',
  }],
  [1816, {
    osm: 30170355, ipr: 82586, sheet: '57-1',
    world: 'af3afb9c7ce6da33572d74626c2bd6516c99e35fb8ea0785a9374d6989eaf134',
    source: '3141a010496571bf717a28a5499a4e11761c34e1523029c37a80285115981b51',
    decoded: '77bec56307685c0138a7eb3e063a8b0a0513b3236dd371c06eaa46021642ce0e',
  }],
  [1224, {
    osm: 27850629, ipr: 93618, sheet: '57-1',
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: 'da5b0a865125668df8f779bde9b85e69fc5abffb9a408115cfe3eae88bfe512a',
    decoded: '55d52f89a3c23ca07e817cfe3e456ed825a99c13b431a0e0ebf898addaf03d79',
  }],
  [1225, {
    osm: 30252140, ipr: 95628, sheet: '57-1',
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: 'acaba5cd80644975fdaad2510e7438cd1c1fd57b6055e60a48651331dd1ec8cf',
    decoded: 'f5407590fd74b47e3d14538fa523c044be86d55301ef0ba957f9134e73b027dd',
  }],
  [1226, {
    osm: 30249560, ipr: 93596, sheet: '57-1',
    world: 'a7803df941724a04b0539e81cf8949d037a0513e0ba24f0a4aa36e9988151aa3',
    source: '093b555000af1ee74285d4add2773bed840927d71875b85a31fc842f0f315838',
    cut: '0d797703385ca12ea2de6eb63b4f39f7cad0e6ebbb6fe84e320df8818e2e4911',
    decoded: '8b7758ac764549e381f78927f0f1509570dee1e53ece5a609a1164eb3c95ffbc',
  }],
  [4338, {
    osm: 30279222, ipr: 85327, sheet: '57-1',
    world: '7fd988a5164621ff14b66bd189738888cbf4e13a92c251382a458fc8ed21ee67',
    source: 'd0db37b2bd271d2c46c35f810e975319859e0bfc8308c5335ca345f73e96506b',
    decoded: 'f0aeeead53798935b8173bf6922f1efe53a72da0242531dac78931166b7947aa',
  }],
  [4339, {
    osm: 30824386, ipr: 81760, sheet: '57-1',
    world: '7fd988a5164621ff14b66bd189738888cbf4e13a92c251382a458fc8ed21ee67',
    source: '4ed3e4e8a004b9bcd1b6d93600783856e006d88eea59857233fe5d7de0696919',
    decoded: 'b114e119536e88f05e68c4767b8c8eb2bf2819f399cd9c4546d7b8216795d601',
  }],
  [4340, {
    osm: 2850988, ipr: 85213, sheet: '57-1',
    world: '7fd988a5164621ff14b66bd189738888cbf4e13a92c251382a458fc8ed21ee67',
    source: 'edfb37709876742da71a982632a134d324143140282a7e1320c70aa61fade2a9',
    cut: '14674cdf77cece151c60d756c5d847776fd0e42d68dfce0ac258a74c8c447628',
    decoded: 'a3e8296999dab04a8ed51787f6edee8ef14392659a855b7e857129df2aabd3d5',
  }],
  [4341, {
    osm: 30279219, ipr: 85827, sheet: '57-1',
    world: '7fd988a5164621ff14b66bd189738888cbf4e13a92c251382a458fc8ed21ee67',
    source: '99a66b454f9d88e79057b48e038a95f2f620fa5f460fab1c7f8448b694c828c5',
    cut: 'd7d8bb614522bde6621dba7e42f6bf6bd9f45012bb891e47b15c2864d3788676',
    decoded: '26251d553916b2094eb95ae7aae4d0a13b25ef1d6ab4c88890c8ba41c491ad84',
  }],
  [637, {
    osm: 37052867, ipr: 72362, sheet: '57-1',
    world: '93f201d9763052870541e215a9d6a9bc4bea2436f245a4c6b7dfcf4ba08806df',
    source: 'bfcec930d1573f053392f4346b2fea0c65e7024151f96d6a32e4c81f975b75e3',
    decoded: '4dfa91e16aec016a5cbb2685427b2d4d809507fc5bbe2d9fe65ff534be77ae48',
  }],
  [638, {
    osm: 37052871, ipr: 73041, sheet: '57-1',
    world: '93f201d9763052870541e215a9d6a9bc4bea2436f245a4c6b7dfcf4ba08806df',
    source: 'f8b7c11e9a13157ed3a754e05537dc31a99ad1141eaedbc7bae0947f444067f7',
    decoded: '311e2681a59fbed41cc12881a24c0187d4214dbfb41876acc0bb48f1f9686447',
  }],
  [195, {
    osm: 30825571, ipr: 77109, sheet: '57-1',
    world: '12359b33e2deb170f90dedfb7616890601184f2e7809593c28bed53818c6222d',
    source: '6d4b34870c5ce3220803ffd45a9f3ed1b772a59a4b6a398dfdf2cae0b9704a04',
    decoded: 'f1bef6df9da22a2421144a55e7683bf45353e7ad42f50289316aea9a415b6d3e',
  }],
  [196, {
    osm: 391350161, ipr: 78812, sheet: '57-1',
    world: '12359b33e2deb170f90dedfb7616890601184f2e7809593c28bed53818c6222d',
    source: 'd5b75be5b6f258902d348ef92d42b1c1b9da39e50a0f50e314d7ad05cce70200',
    decoded: '6dc8109f700cb818b2950bdb0927295a616c578982d6263598a60d7447a40fd0',
  }],
  [199, {
    osm: 141898351, ipr: 73674, sheet: '57-1',
    world: '12359b33e2deb170f90dedfb7616890601184f2e7809593c28bed53818c6222d',
    source: '4f30983d1bb88c15fd3f1529fbd2e33a17fecd654413a6085a0276409a61a414',
    cut: '0e2a7228bdbf9d271a482cc0c7020059cc84fcb555e566ba96452186a5fbdec4',
    decoded: '5a96c0d3a3fbb9d91da8ff553b956600eeb7083237794280da3b86e234c8aae7',
  }],
  [200, {
    osm: 37086998, ipr: 75388, sheet: '57-1',
    world: '12359b33e2deb170f90dedfb7616890601184f2e7809593c28bed53818c6222d',
    source: '18d599150c60239afd818940fd8254ea21e1d2ce4431a1e5acbe632b528908fe',
    decoded: '636f2054f083764d11b7be75da7aaad450da7897ec280519b21290aca7c37da8',
  }],
  [4381, {
    osm: 30867772, ipr: 76500, sheet: '57-1',
    world: 'b37401d378745a1a933072e5919f8ef84a5a06c48ada11ad50e5d62c2e20bb02',
    source: '971590c02eb048ca3404b969bddb97b61310e000ea10dd6f31e121422b59973f',
    decoded: '6be59a58974f4f662c33f60fb51e8f720351b0fdb86efefcb104095b47438b8a',
  }],
  [4027, {
    osm: 30286744, ipr: 83352, sheet: '57-1',
    world: '2a2a3af599602222df7caac8ec17799b890791d9ae9c12c271d769515d0de67f',
    source: 'b845f166ca745a03b036a409a1115b53668442168c146b87586c4adf88ea3853',
    cut: '357de9d59b558d7f21f0d6e14bfc2f30e6d3a0f4fbf8979d54b014c431b48244',
    decoded: 'c8ed48cb1bc9761e7ae6658f51360f7321bc2dc6386754a674133cf1765da340',
  }],
  [4526, {
    osm: 31616970, ipr: 76787, sheet: '57-1',
    world: 'fd2a1876350f9e91943d3ab1826b5cd8b8f0bb3809443d737836daaa49cbc2bd',
    source: 'c992fa1f2535552e42650e3bddba6d3ec983069a1f38251d4c5184334b767835',
    decoded: '7bcc2b404bbe3d2dfcf82a9250805c230f6108a3ce1f512f46ed5681d0a3837a',
  }],
  [3903, {
    osm: 73476, ipr: 75563, sheet: '57-1',
    world: '6dbc17cde8222dbeb9003402b418b491cd12a31a07548f3913ad078aa703fdf9',
    source: '0a56d9aef9b7d1f43cc610e636d67266457b932e2ec627b3d56996cb2894bbd9',
    cut: '9136d2265374a9865c23b0538478b5e19bb45765dfc48bc161ba1253f60dc7e9',
    decoded: '2c704c5e5b9bd02697c50a512823ce06d396587a5816213f28cabb2c143135be',
  }],
]);
const sha = faces => createHash('sha256').update(JSON.stringify(faces)).digest('hex');

// Při vydání vyžadovat celý původní vstup. Dekódované plochy jsou
// dovoleny výhradně pro opakované zabalení mimo tento krok.
export function verifyPreciseInputs(objects, matches, world) {
  assert.equal(preciseSlots.length, proofs.size);
  for (const { slot, tx, tz } of preciseSlots) {
    const p = proofs.get(slot);
    const rows = matches.filter(m => m.slot === slot || m.osmIds.includes(p.osm));
    assert(rows.length === 1 && rows[0].slot === slot && rows[0].status === 'accepted' &&
      rows[0].candidates[0].id === p.ipr && world['world/' + tileFile(tx, tz)].sha256 === p.world, 'Jiná vazba IPRP.');
    assert.deepEqual(rows[0].osmIds, [p.osm]);
    const sources = objects.filter(o => o.slot === slot || o.id === p.ipr);
    const [o] = sources;
    assert(sources.length === 1 && o.slot === slot && o.id === p.ipr && o.sheet === p.sheet &&
      !o.invalid.length && sha(o.faces) === p.source, 'Neúplný zdroj IPRP.');
  }
}

// Nerudova, list 57-1, Střecha PolygonZ 54009. Otisk jediného prstence
// po převodu do místních metrů. Klín 4–5–0 se ve Float32 obrátí.
// Nahradit pouze úhlopříčku 4–0 dvojice 8/11 za 2–5 před kvantováním.
export function nerudovaCut(faces) {
  const panel = faces.slice(8, 12);
  const [e, f, a] = panel[0].points;
  const [, b, c] = panel[1].points;
  const d = panel[2].points[1];
  const ring = [a, b, c, d, e, f];
  assert.equal(sha([ring]), 'ce44fb618f40261281b8f53bd142434c7ed72ffb0dbbc7ddf89424d6459df5f5');
  const face = (...points) => ({ kind: 1, points });
  assert.deepEqual(panel, [face(e, f, a), face(a, b, c), face(c, d, e), face(e, a, c)]);
  const ny = t => cross(t)[1];
  const gpu = t => t.map(p => p.map(Math.fround));
  assert(ny([e, f, a]) < 0 && ny(gpu([e, f, a])) > 0, 'Chybí obrácený klín Float32.');
  const [nx, y, nz] = cross([e, a, c]);
  assert(y < 0 && ring.every(([x, h, z]) =>
    Math.abs(h - e[1] + (nx * (x - e[0]) + nz * (z - e[2])) / y) <= .001), 'Zlom uvnitř desky.');
  const result = faces.slice();
  result[8] = face(c, e, f);
  result[11] = face(a, c, f);
  for (const project of [t => t, gpu]) {
    const triangles = result.slice(8, 12).map(t => project(t.points));
    const ref = asPolygon(project(ring).map(([x, , z]) => [x, z]));
    const { gap, outside, overlap } = coverage(triangles, ref);
    assert(triangles.every(t => ny(t) < 0) && gap + outside + overlap < 1e-8, 'Chybné krytí desky.');
  }
  assert.equal(sha(result), proofs.get(3903).cut, 'Změněná střecha po řezu.');
  return result;
}

function plateReplacer(faces, result) {
  return function replace(indices, ring, plane, triangles) {
    const [a, b, c] = faces[plane].points;
    const [nx, y, nz] = cross([a, b, c]);
    assert(y < 0 && ring.every(([x, h, z]) =>
      Math.abs(h - a[1] + (nx * (x - a[0]) + nz * (z - a[2])) / y) <= .001), 'Zlom uvnitř řezu.');
    const vertices = new Set(indices.flatMap(i => faces[i].points.map(String)));
    assert.deepEqual(new Set(ring.map(String)), vertices);
    assert.deepEqual(new Set(triangles.flat().map(String)), vertices);
    for (const project of [t => t, t => t.map(p => p.map(Math.fround))]) {
      const ref = asPolygon(project(ring).map(([x, , z]) => [x, z]));
      const tris = triangles.map(project);
      const { gap, outside, overlap } = coverage(tris, ref);
      assert(tris.every(t => cross(t)[1] < 0) && gap + outside + overlap < 1e-8, 'Chybné krytí řezu.');
    }
    indices.forEach((i, j) => { result[i] = { kind: 1, points: triangles[j] }; });
  };
}

// List 57-1. Pouze vnitřní úhlopříčky uvnitř původních desek.
export function rytirskaPlateCuts(slot, faces) {
  assert(slot === 4340 || slot === 4341);
  const proof = proofs.get(slot);
  assert.equal(sha(faces), proof.source, 'Změněná střecha Rytířské.');
  const result = faces.slice();
  const replace = plateReplacer(faces, result);
  if (slot === 4340) {
    // PolygonZ 8719. Úhlopříčky 0–5 a 0–4 by na hraně s 173673132
    // oddělily úsek kratší než 1 mm, který by při sestavení štítu vypadl.
    const [p, r, t] = faces[17].points, [u, v] = faces[13].points;
    replace([13, 16, 17], [p, r, t, u, v], 17, [[p, r, v], [r, t, u], [r, u, v]]);
    // PolygonZ 8721, 4–1 → 0–2.
    const [d, b, a] = faces[23].points, c = faces[25].points[2];
    replace([23, 25], [a, b, c, d], 25, [[a, b, c], [a, c, d]]);
  } else {
    // U čp. 526 se po usazení v desce 9517 ztratí líc ve Float32 (5–0 → 3–6).
    const [c, d, a] = faces[0].points, b = faces[4].points[0];
    replace([0, 4], [a, b, c, d], 4, [[b, c, d], [a, b, d]]);
    // PolygonZ 9520, 0–2 → 1–3.
    const [e, g, f] = faces[13].points, h = faces[14].points[1];
    replace([13, 14], [e, f, g, h], 14, [[f, g, h], [e, f, h]]);
  }
  assert.equal(sha(result), proof.cut, 'Změna po řezu Rytířské.');
  return result;
}

// Tržiště, list 57-1, Střecha PolygonZ. Jen části uvnitř čtyř desek.
// Pořadí vrcholů je pořadí obvodu měněné části. U 24781 se zlom na
// hraně 0–2 a trojúhelník 0–1–2 vůbec nemění. U 24775 se vedle
// obráceného klínu převrací také sousední trojúhelník až ve Float32.
export function trzistePlateCuts(faces) {
  const proof = proofs.get(4027);
  assert.equal(sha(faces), proof.source, 'Změněná střecha Tržiště.');
  const result = faces.slice();
  const replace = plateReplacer(faces, result);
  // 24775: dvě vnitřní úhlopříčky pětiúhelníku 0–2–3–4–5.
  const [e, a, f] = faces[12].points, [c, d] = faces[14].points;
  replace([12, 14, 15], [a, c, d, e, f], 15, [[d, e, f], [c, d, f], [a, c, f]]);
  // 24776, 24781, 24787: vždy jedna úhlopříčka dvou sousedních trojúhelníků.
  const [u, w, v] = faces[18].points, t = faces[21].points[0];
  replace([18, 21], [t, u, v, w], 21, [[t, u, v], [t, v, w]]);
  const [j, g, k] = faces[34].points, i = faces[36].points[0];
  replace([34, 36], [g, i, j, k], 36, [[i, j, k], [g, i, k]]);
  const [l, n, m] = faces[46].points, o = faces[49].points[2];
  replace([46, 49], [l, m, n, o], 49, [[m, n, o], [l, m, o]]);
  assert.equal(sha(result), proof.cut, 'Změna po řezu Tržiště.');
  return result;
}

// Znovuzabalení dekódovaných dat už žádný řez neprovádí.
// Josefov, list 57-1, PolygonZ 34578. Vnitřní 1–4 → 0–2.
// Třetí líc desky (4–2–3) zůstává původní.
export function josefovPlateCut(faces) {
  const proof = proofs.get(199);
  assert.equal(sha(faces), proof.source, 'Změněná střecha Josefova.');
  const result = faces.slice();
  const [b, d, a] = faces[12].points, c = faces[14].points[0];
  plateReplacer(faces, result)([12, 14], [a, b, c, d], 14, [[a, b, c], [a, c, d]]);
  assert.equal(sha(result), proof.cut, 'Změna po řezu Josefova.');
  return result;
}

// Václavské náměstí, list 57-1. PolygonZ 81665, vnitřní 0–2 → 1–3.
// Přesné XZ potřebuje jiná deska (19764), kde dm zruší celý trojúhelník.
export function vaclavskePlateCut(faces) {
  const proof = proofs.get(1226);
  assert.equal(sha(faces), proof.source, 'Změněná střecha Václavského náměstí.');
  const result = faces.slice();
  const [c, d, a] = faces[18].points, b = faces[19].points[2];
  plateReplacer(faces, result)([18, 19], [a, b, c, d], 18, [[a, b, d], [b, c, d]]);
  assert.equal(sha(result), proof.cut, 'Změna po řezu Václavského náměstí.');
  return result;
}

function pack(object, spec) {
  const { slot, tx, tz } = spec;
  const p = proofs.get(slot), digest = sha(object.faces);
  assert((object.id === undefined || object.id === p.ipr) &&
    (digest === p.decoded || (digest === p.source && object.id === p.ipr && object.sheet === p.sheet &&
      !object.invalid.length)), 'Neověřené plochy IPRP.');
  const vertices = [], indices = [], ids = new Map();
  const cut = slot === 199 ? josefovPlateCut : slot === 1226 ? vaclavskePlateCut :
    slot === 3903 ? nerudovaCut : slot === 4027 ? trzistePlateCuts :
    slot === 4340 || slot === 4341 ? faces => rytirskaPlateCuts(slot, faces) : undefined;
  // Jediná mřížka pro všechny líce domu. IPRP ukládá její celočíselné
  // násobky beze změny měřítka čtečky. Při dalším balení musí být pevná.
  const units = p.units ?? PRECISE_XZ;
  assert(Number.isInteger(PRECISE_XZ / units) && units > IPR3_QUANTIZATION);
  const xz = value => Math.round(value * units) * (PRECISE_XZ / units);
  let faces = object.faces;
  if (digest === p.source) {
    if (cut) faces = cut(faces);
    if (spec.d93 || spec.d109) {
      faces = repairSkin(faces);
      assert.equal(sha(faces), p.repaired, 'Změněná síť po sjednocení hran IPRP.');
    }
    // Stejná dolní mez dvojnásobku plochy jako u detailů ve fitIprRoof.
    // Testujeme před kvantováním. Zaokrouhlení Y jinak může vytvořit
    // viditelný líc z původně nevykreslené tenké části (27627769).
    if (spec.d91 || spec.d92 || spec.d93 || spec.d109) faces = faces.filter(f => f.kind !== 2 || Math.hypot(...cross(f.points)) >= 0.15);
  }
  for (const { kind, points } of faces) {
    const triangle = points.map(([x, y, z]) => {
      const dx = x - tx * TILE_SIZE, dz = z - tz * TILE_SIZE;
      const h = Math.round(y * (spec.millimetres ? 1000 : IPR3_QUANTIZATION));
      if (spec.millimetres) assert(h > 0 && h <= 32767 && Math.abs(y - h / 1000) <= 0.0005,
        'Výška mimo rozsah milimetrového IPRP.');
      assert(dx >= 0 && dx <= TILE_SIZE && dz >= 0 && dz <= TILE_SIZE && h >= -32768 && h <= 32767,
        'Vrchol mimo rozsah IPRP.');
      const v = [xz(dx), h, xz(dz)];
      const key = v.join();
      if (!ids.has(key)) ids.set(key, vertices.push(v) - 1);
      return ids.get(key);
    });
    indices.push([...triangle, kind]);
  }
  assert(vertices.length === spec.vertices && indices.length === spec.triangles &&
    vertices.length <= 65535 && indices.length <= 65535, 'Změněné počty IPRP.');
  if (spec.d91 || spec.d92 || spec.d93) {
    const original = new Set(faces.flatMap(f => f.points.map(point => point.join())));
    assert.equal(vertices.length, original.size, 'Sloučené vrcholy IPRP.');
  }
  return { slot, vertices, indices };
}

export function splitPrecise(objects, borders) {
  const standard = [], precise = new Map();
  for (const object of objects) {
    const spec = preciseSlots.find(p => p.slot === object.slot);
    if (!spec) { standard.push(object); continue; }
    assert(!borders.has(object.slot), 'Místní objekt IPRP nesmí mít přílohu.');
    const file = tileFile(spec.tx, spec.tz);
    if (!precise.has(file)) precise.set(file, []);
    precise.get(file).push(pack(object, spec));
  }
  return { standard, precise };
}

export function appendPrecise(files, precise) {
  for (const [file, parts] of precise) {
    const tile = files.find(t => t.file === file);
    assert(tile, 'Chybí původní dlaždice IPRP.');
    const split = tile.bytes.toString('ascii', 0, 4) === 'IPRB';
    if (file === 't_-2_-1.bin') {
      assert.equal(createHash('sha256').update(tile.bytes).digest('hex'),
        '802ca190786155e873d06c9a5b4b1034eede8df7b6686854d70d9b5edadf1c2d', 'Změněný základ IPRB Klárova.');
    }
    if (file === 't_-3_0.bin') {
      assert.equal(createHash('sha256').update(tile.bytes).digest('hex'),
        tile.slots.includes(4028) ? 'fd3bfe0feddb0e1a6d895eafd8afbca50d2858cac3f018e9d534886a60125447' :
        '96dd9fd5190e3265fda83b60765f631647256960897d7c9b8249bc19aaa81b2d', 'Změněný základ IPRB Tržiště.');
    }
    if (file === 't_-3_-1.bin') {
      assert.equal(createHash('sha256').update(tile.bytes).digest('hex'),
        '5ad21c15c0aa60b82c760cc475f18aca2160d4f953b60542ef78ee08130223b3', 'Změněný základ IPRB Nerudovy.');
    }
    if (file === 't_0_-1.bin') {
      assert.equal(createHash('sha256').update(tile.bytes).digest('hex'),
        split ? '94be47feecc5690d2d202dc42cbd1eb0e8c512476a68262681dd1b49c2138949' :
          'e676ee5e572e7b57701fc172e1569eaad7ef7383632e40e995138a47041941a4', 'Změněný základ IPRC Týna.');
    }
    if (file === 't_-1_-1.bin') {
      assert.equal(createHash('sha256').update(tile.bytes).digest('hex'),
        split && tile.slots.includes(198) ? '327963c0105e3ee4a577db6bc5fba9322ce7621a315e37e660f4ccc7a7feac41' :
        split ? 'b6990d6e74ef1e6e2754958754b4cbb69301684c7e247400ade445b803b1c8c2' :
          'b98cdf2fe1ab4eae82b212d7154034df60b9d37c75810af73cdc631740389228', 'Změněný základ IPRC Josefova.');
    }
    // Připnuté číslování přesných vrcholů. Pořadí líců i souřadnice zůstávají stejné.
    if (file === 't_-1_-1.bin' && parts.some(p => p.slot === 199)) {
      reorder(parts, {
        195: [67,1,2,3,4,5,6,12,8,32,7,11,9,50,51,15,16,17,10,69,54,21,25,64,24,20,26,27,28,29,30,31,19,68,34,41,36,78,38,39,40,65,42,43,44,35,46,47,48,52,23,14,22,53,49,55,56,57,58,59,60,61,45,63,13,70,66,0,33,18,37,71,72,73,74,75,76,77,62],
        196: [0,1,3,31,4,5,7,6,21,8,10,15,59,52,44,11,16,17,18,19,13,12,23,42,58,34,38,27,28,29,30,32,37,33,25,24,26,35,14,39,40,41,22,43,56,20,9,57,50,36,51,45,46,53,54,55,2,49,48,47,60,61,62],
        199: [21,39,115,40,56,86,31,99,8,9,10,13,5,70,94,105,59,43,58,19,24,20,90,102,25,60,26,27,28,29,32,18,37,100,34,50,71,11,35,42,89,74,1,0,4,45,46,47,52,77,57,48,14,91,53,55,54,97,16,44,78,61,68,15,79,101,87,30,64,69,73,85,112,23,22,103,104,51,109,92,107,83,38,6,84,81,82,106,3,41,7,72,12,108,114,2,75,66,49,80,95,33,96,98,76,118,93,120,127,88,160,113,110,116,117,119,130,162,122,138,125,65,139,121,123,124,129,63,153,135,131,128,133,62,132,136,147,149,36,172,146,141,159,165,142,145,126,143,140,67,148,134,150,155,137,156,151,154,158,164,152,163,161,157,17,111,144,170,169,171,167,168,166],
      });
    }
    const w = new ByteWriter();
    w.bytes([PRECISE_MAGIC >>> 24, (PRECISE_MAGIC >>> 16) & 255, (PRECISE_MAGIC >>> 8) & 255, PRECISE_MAGIC & 255]);
    const compact = parts.some(p => p.slot === 200);
    w.u16(compact ? COLUMN_VERSION : PRECISE_VERSION);
    w.i16(tile.tx);
    w.i16(tile.tz);
    w.u16(parts.length);
    let base = tile.bytes;
    if (parts.some(p => p.slot === 2380 || p.slot === 1229)) {
      assert.equal(createHash('sha256').update(base).digest('hex'), split
        ? '47a5fae1a9a90490e950c2452f996aa1764b56bf26113626ed61bb70234982bd'
        : '70de7ef68f021effcad36329d975386f0667ecd07eb8ec3d7d21d0334bb9554c');
      if (split) {
        const header = Buffer.from(base.subarray(0, 16));
        const end = 16 + header.readUInt32LE(12);
        const block = compactIprBlock(base.subarray(16, end));
        header.writeUInt32LE(block.length, 12);
        base = Buffer.concat([header, block, base.subarray(end)]);
      } else base = compactIprBlock(base);
    }
    w.u32(base.length);
    w.bytes(base);
    parts.sort((a, b) => a.slot - b.slot);
    for (const { slot, vertices, indices } of parts) {
      w.u16(slot);
      w.u16(vertices.length);
      w.u16(indices.length);
      if (!compact) {
        for (const [x, y, z] of vertices) { w.i32(x); w.i16(y); w.i32(z); }
        for (const [a, b, c, kind] of indices) { w.u16(a); w.u16(b); w.u16(c); w.u8(kind); }
      }
      tile.vertices += vertices.length;
      tile.triangles += indices.length;
    }
    if (compact) {
      // Číslování je místní pro každou střechu. Přesné části D61 zachovají i pořadí vrcholů.
      for (const { vertices } of parts) {
        assert(vertices.length <= 256, 'Přetečení indexu IPRP.');
        for (const [x, , z] of vertices) { w.i32(x); w.i32(z); }
      }
      for (const { vertices } of parts) for (const [, y] of vertices) w.i16(y);
      for (const { indices } of parts) for (const [, , , kind] of indices) w.u8(kind);
      for (const { indices } of parts) for (const [a, b, c] of indices) { w.u8(a); w.u8(b); w.u8(c); }
    }
    const bytes = w.finish();
    const decoded = decodeIprTile(bytes.buffer, tile.tx, tile.tz);
    if (split && (file === 't_0_-1.bin' || file === 't_-1_-1.bin')) {
      assert.equal(createHash('sha256').update(bytes).digest('hex'), file === 't_0_-1.bin'
        ? '4de1e6696c2b3efd825c48ac4a12c0f8db58cba82615280d1faaa0b419e1b9f9'
        : compact ? 'dc5bb615e2f77fb649c7bcf20025b69eb7cd42027a9bacbada86f56318317e1b'
        : tile.slots.includes(198) ? '985ef9b9c09b1efc144d856c83263a261dd1095e5656e3ad9765229086757055'
        : '8ea351a388cc223e86ffcdff31def919b40a1dc66d46d5de276a52586f253e31', 'Změněný přesah v IPRP.');
    }
    for (const { slot } of parts) {
      const faces = decoded.get(slot);
      assert.equal(sha(faces), proofs.get(slot).decoded, 'Jiný výstup IPRP.');
      const skin = faces.filter(f => f.kind === 1).map(f => f.points);
      assert(skin.every(t => cross(t)[1] < 0 && cross(t.map(p => p.map(Math.fround)))[1] < 0) &&
        coverage(skin).overlap < 1e-8, 'Obrácená nebo překrytá deska IPRP.');
    }
    tile.preciseXZUnitsPerMeter = PRECISE_XZ;
    tile.bytes = Buffer.from(bytes);
    tile.slots = [...decoded.keys()];
  }
  return files;
}
