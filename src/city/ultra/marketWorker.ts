// Worker geometrie vánočního trhu Ultra: její výpočet by hru zastavil na víc než sekundu.
import { marketShapes, packMarket, type MarketPlan, type MarketReply } from './marketGeometry';

const port = self as unknown as Worker, post = (m: MarketReply, transfer: ArrayBuffer[] = []) => port.postMessage(m, transfer);
port.onmessage = (e: MessageEvent<MarketPlan>) => {
  try {
    const { shapes, transfer } = packMarket(marketShapes(e.data));
    post({ shapes }, transfer);
  } catch (error) { post({ error: String(error) }); }
};
