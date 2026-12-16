import { ScopeLineItem } from '../types';
import { getAccurateScopeCostCode } from './tenderBreakdownTemplates';

// Tier-1 Category Header Codes in Master Cost Code List 2026 (Section headers / subtotals, NOT leaf line items)
export const ZENITH_TIER1_CATEGORY_CODES = new Set<string>([
  '10000', '10100', '11000', '12000', '13000', '14000',
  '20000', '20100', '20200', '20300', '20400', '20500',
  '20600', '20700', '20800', '20900', '21000', '21100',
  '21200', '21300', '21400', '21500', '21600', '21800',
  '30000'
]);

// Complete Official 2026 Zenith Master Cost Code Dictionary (Tier-2 Cost Codes)
export const ZENITH_2026_COST_CODE_DESCRIPTIONS: Record<string, string> = {
  // Preconstruction Soft Costs (10000 - 14020)
  '10010': 'Architectural Design / Plans & Drawings',
  '10120': 'Interior Design & Management',
  '11010': 'Mechanical Engineering',
  '11020': 'Structural Engineering',
  '11030': 'Electrical Engineering',
  '11040': 'DSSP Engineering',
  '11050': 'Engineering Soil Bearing Testing',
  '11060': 'Building Envelope & Energy Model Engineering',
  '11070': 'Geotechnical and Slope Stability Testing',
  '11080': 'Phase 1 and Environmental Reports',
  '12010': 'Land Use Permit / Zoning',
  '12020': 'Demolition Permit',
  '12030': 'Development Permit',
  '12040': 'Permission to Permit (via sub-trade)',
  '12050': 'Building Permit',
  '12060': 'City Levy (Off Site Levy Payment)',
  '12070': 'City DSSP Review',
  '12080': 'Utility Disconnections',
  '12090': 'Surface Improvements and Mobility',
  '12110': 'Street Lighting',
  '12120': 'City Road Closure & Parking Permits',
  '13010': 'Surveys & Elevations',
  '13020': 'Survey Condominium Plan',
  '13030': 'RPR - Real Property Report',
  '14010': 'Course of Construction Insurance & General Liability',
  '14020': 'New Home Warranty / Rental Use Designation',

  // Construction Hard Costs (20020 - 21880)
  '20020': 'Demolition',
  '20030': 'Tree Removal',
  '20040': 'Excavation, Other Earthworks & DSSP Install',
  '20050': 'Shoring & Shotcrete',
  '20060': 'Asbestos Bulk Testing',
  '20070': 'Asbestos Removal',
  '20120': 'Water and Offsite Services',
  '20130': 'Hydrovex',
  '20140': 'DSSP Site Works (Off Site Servicing & Engineering)',
  '20150': 'DSSP Materials',
  '20201': 'Retaining Wall',
  '20202': 'Footing & Foundation (cribbing/rebar/labour)',
  '20203': 'Concrete Supply',
  '20204': 'Damp Proofing, Gravel & Weeping Tile',
  '20205': 'Firewall / Non-Combustibles',
  '20206': 'Basement Slab',
  '20207': 'Exterior Flatwork',
  '20208': 'Precast Steps',
  '20209': 'Concrete Coring and Scanning',
  '20210': 'Interior Concrete / Flatwork',
  '20310': 'Framing Material',
  '20320': 'Framing Labour',
  '20330': 'Interior Stairs',
  '20340': 'Structural Steel and Metal Work',
  '20350': 'Window Wells',
  '20360': 'Framing, Drywall, Ceilings & Firestopping Package',
  '20410': 'Exterior Doors',
  '20420': 'Windows',
  '20430': 'Building Envelope Seal / Window Sealant',
  '20510': 'Sloped Roof',
  '20520': 'Flat Roof',
  '20530': 'Decking',
  '20540': 'Rainware, Downspouts and Gutters',
  '20610': 'Masonry',
  '20620': 'Stucco',
  '20630': 'Exterior Finishing & Cladding',
  '20640': 'Soffit & Fascia',
  '20650': 'Exterior Railing',
  '20660': 'Exterior Stairs',
  '20670': 'Exterior Privacy Screen',
  '20680': 'Mailbox / House Numbers',
  '20710': 'Plumbing & Gas Rough-In & Final',
  '20720': 'Hydronic Heating / Boiler System',
  '20721': 'Snow Melt Boiler System',
  '20730': 'Sprinkler System',
  '20731': 'Fire Protection',
  '20740': 'Fireplace Supply & Install',
  '20750': 'Additional Gas Lines',
  '20810': 'Electrical Rough-In & Final',
  '20820': 'ENMAX - Power / Transformer',
  '20830': 'EV Rough-In',
  '20840': 'Electrical Fire Alarm System',
  '20901': 'Heating Rough-in & Final',
  '20902': 'Air Conditioning',
  '21010': 'Appliances',
  '21020': 'Appliance Install / Wine Room Cooling',
  '21110': 'Drywall & Insulation',
  '21130': 'Spray Foam',
  '21160': 'Firestopping',
  '21210': 'Tile Material',
  '21220': 'Tile Labour',
  '21230': 'Flooring Material',
  '21240': 'Flooring Labour',
  '21250': 'Specialty Flooring Material & Labour',
  '21310': 'Interior Paint',
  '21320': 'Exterior Paint',
  '21420': 'Cabinets & Built-ins',
  '21430': 'Finishing Labour',
  '21510': 'Plumbing Fixtures',
  '21520': 'Light Fixtures',
  '21530': 'Interior Glass',
  '21540': 'Mirrors',
  '21550': 'Finishing Material',
  '21560': 'Finishing Lockout Package',
  '21570': 'Countertops',
  '21580': 'Interior Railings',
  '21590': 'Window Coverings',
  '21591': 'Wall Coverings',
  '21592': 'Decorative Wall Plaster',
  '21593': 'Upholstery & Drapery',
  '21594': 'Signage',
  '21595': 'Specialty Items / Accessibility Systems',
  '21596': 'Entertainment System (Speakers etc.)',
  '21597': 'Smart Home System',
  '21598': 'Elevator (Supply & Install)',
  '21599': 'Sauna System',
  '21610': 'Trees, Decorative Rock, Sod',
  '21620': 'Fencing',
  '21630': 'Irrigation System',
  '21810': 'Garage Lumber',
  '21820': 'Garage Roof',
  '21830': 'Garage Entry Exterior Door',
  '21840': 'Overhead Garage Door',
  '21850': 'Garage Slab',
  '21860': 'Storage Mobility Locker / Bicycle Rack',
  '21870': 'Waste Container (Molok System)',
  '21880': 'Car Lift',

  // General Conditions / Miscellaneous General (30010 - 30140)
  '30010': 'Construction Support',
  '30020': 'Winter Conditions & Heat',
  '30030': 'Safety Fencing',
  '30040': 'Miscellaneous (Tools, Equipment, Materials etc.)',
  '30041': 'Site Maintenance (repairs, site labour etc.)',
  '30050': 'Dumpster / Waste & Disposals',
  '30060': 'Port-A-Potty',
  '30070': 'Administration and Accounting',
  '30090': 'Final Unit Clean',
  '30110': 'Site Utilities (Electricity)',
  '30111': 'Site Utilities (Security & Internet)',
  '30120': 'Site Utilities (Gas)',
  '30130': 'Management Fee',
  '30140': 'Contingency'
};

// Ordered Fallback Rollup Chains when a project uses combined Tender Scopes
// First checks if the project has a dedicated scope for the exact code; if not, walks the chain in order.
export const ZENITH_SUBCODE_ROLLUP_CHAIN: Record<string, string[]> = {
  '12040': ['20120', '20040'],          // Permission to Permit -> Water & Offsite Services -> Excavation
  '20030': ['20020', '20040'],          // Tree Removal -> Demolition -> Excavation
  '20050': ['20050'],                   // Shoring (only maps if Shoring scope exists; otherwise stays flagged for review)
  '20060': ['20020'],                   // Asbestos Bulk Testing -> Demolition
  '20070': ['20020'],                   // Asbestos Removal -> Demolition
  '20130': ['20150', '20040'],          // Hydrovex -> DSSP Materials -> Excavation (Single/Duplex)
  '20140': ['20120', '20040', '20150'], // DSSP Site Works -> Water & Offsite -> Excavation -> DSSP Materials
  '20150': ['20150', '20040'],          // DSSP Materials -> DSSP Materials -> Excavation (Single/Duplex)
  '20201': ['20202'],                   // Retaining Wall -> Footing & Foundation
  '20203': ['20202', '20206'],          // Concrete Supply -> Footing & Foundation -> Basement Slab
  '20204': ['20206', '20202'],          // Damp Proofing, Gravel & Weeping Tile -> Basement Slab
  '20205': ['20202', '21110'],          // Firewall / Non-Combustibles -> Footing & Foundation
  '20209': ['20202', '20206'],          // Concrete Coring & Scanning -> Footing & Foundation
  '20210': ['20206', '20202'],          // Interior Concrete / Suspended Slabs -> Basement Slab / Foundation
  '20420': ['20410'],                   // Windows -> Exterior Doors & Windows
  '20520': ['20520', '20510'],          // Flat Roof -> Roofing
  '20640': ['20630'],                   // Soffit & Fascia -> Exterior Finishing
  '20670': ['20630', '20650'],          // Exterior Privacy Screen -> Exterior Finishing
  '20720': ['20710', '20901'],          // Hydronic Heating / Boiler -> Plumbing & Gas Rough-In & Final
  '20721': ['20710', '20901'],          // Snow Melt Boiler -> Plumbing & Gas Rough-In & Final
  '20731': ['20730'],                   // Fire Protection -> Sprinkler System
  '20750': ['20710'],                   // Additional Gas Lines -> Plumbing & Gas Rough-In & Final
  '20820': ['20810'],                   // ENMAX Power / Transformer -> Electrical Rough-In & Final
  '20830': ['20810'],                   // EV Rough-In -> Electrical Rough-In & Final
  '20840': ['20810'],                   // Electrical Fire Alarm System -> Electrical Rough-In & Final
  '20902': ['20901'],                   // Air Conditioning -> HVAC
  '21020': ['21010'],                   // Appliance Install / Wine Room -> Appliances
  '21230': ['21230', '21210'],          // Flooring Material -> Flooring Material & Labour (if present) else Tile and Flooring Material
  '21240': ['21240', '21230', '21210'], // Flooring Labour -> Flooring Labour (primary!) -> Flooring Material & Labour -> Tile & Flooring Material
  '21320': ['20630', '21310'],          // Exterior Paint -> Exterior Finishing
  '21510': ['21510', '21570'],          // Plumbing Fixtures -> Plumbing Fixtures (primary!)
  '21540': ['21530'],                   // Mirrors -> Interior Glass and Mirrors
  '21560': ['21550', '21530'],          // Finishing Lockout Package -> Finishing Materials (primary!)
  '21591': ['21590'],                   // Wall Coverings -> Window Coverings (if no standalone scope)
  '21592': ['21590'],                   // Decorative Wall Plaster
  '21593': ['21590'],                   // Upholstery & Drapery
  '21620': ['21610'],                   // Fencing -> Landscaping & Fencing
  '21630': ['21610'],                   // Irrigation System -> Landscaping & Fencing
  '21810': ['20310'],                   // Garage Lumber -> Framing Materials
  '21820': ['20510', '20520'],          // Garage Roof -> Roofing
  '21850': ['20206'],                   // Garage Slab -> Basement Slab / Garage Slab / Weeping & Gravel
  '21870': ['21610']                    // Molok Waste Container -> Landscaping & Fencing
};

export function isSoftCostOrGeneralConditionCode(code: string): boolean {
  const c = code.trim();
  if (c === '12040') return false; // 12040 Permission to Permit is tendered under Water & Offsite Services
  return /^1\d{4}$/.test(c) || /^3\d{4}$/.test(c);
}

export function isSectionSubtotalOrHeaderLabel(rawText: string): boolean {
  const t = rawText.trim().toLowerCase();
  if (!t) return true;
  if (/^(total\b|sub\s*-?\s*total\b|cost\s+summary\b|gst\b|hst\b|pst\b|tax\b|interest\s+reserve\b)/i.test(t)) {
    return true;
  }
  if (/\b(total\s+soft\s+costs?|total\s+hard\s+costs?|total\s+construction|total\s+preconstruction|total\s+project\s+budget|total\s+costs|total\s+contingency|total\s+management\s+fee)\b/i.test(t)) {
    return true;
  }
  const exactHeaders = new Set([
    'preconstruction soft cost', 'preconstruction soft costs', 'construction hard costs',
    'general conditions', 'sitework', 'site work', 'concrete foundation', 'foundation & concrete',
    'wood framing', 'framing', 'framing & structural', 'doors & windows', 'exterior envelope',
    'roofing & rainware', 'roofing & building envelope', 'exterior finishings', 'mechanical',
    'plumbing & gas', 'electrical', 'hvac', 'heating', 'drywall & insulation', 'paint', 'painting',
    'carpentry & millwork', 'interior finishings', 'tile & flooring', 'appliances', 'garage',
    'surface improvements', 'landscaping', 'specialty items', 'shallow utilities', 'building construction',
    'miscellaneous general', 'city of calgary', 'engineering', 'surveying', 'coverage & warranty',
    'interior design', 'demo & excavation', 'dssp & site works'
  ]);
  if (exactHeaders.has(t.replace(/\s*\([^)]*\)\s*/g, '').trim())) return true;
  return false;
}

// Infers the official 5-digit Zenith 2026 cost code from a budget row description when a sheet omits the Cost Code column
export function inferZenithCostCodeFromDescription(desc: string): string | null {
  if (!desc || typeof desc !== 'string') return null;
  const clean = desc.trim();
  if (!clean || isSectionSubtotalOrHeaderLabel(clean)) return null;
  const s = clean.toLowerCase().replace(/[^a-z0-9\s/&'-]/g, ' ').replace(/\s+/g, ' ').trim();

  // Soft Costs & General Conditions (10000s & 30000s) so they classify accurately rather than false-matching trade scopes
  if (/\bpermission\s+to\s+permit\b/.test(s)) return '12040';
  if (/\b(architect|architectural\s+bp|architectural\s+plans|architectural\s+design)\b/.test(s)) return '10010';
  if (/\b(interior\s+design|construction\s+detailing)\b/.test(s)) return '10120';
  if (/\bmechanical\s+engineering\b/.test(s)) return '11010';
  if (/\bstructural\s+engineering\b/.test(s)) return '11020';
  if (/\belectrical\s+engineering\b/.test(s)) return '11030';
  if (/\bdssp\s+engineering\b/.test(s)) return '11040';
  if (/\bsoil\s+bearing\b/.test(s)) return '11050';
  if (/\b(energy\s+model|building\s+envelope\s+engineering)\b/.test(s)) return '11060';
  if (/\b(geotech|geo-tech|slope\s+stability)\b/.test(s)) return '11070';
  if (/\b(phase\s+1|environmental|appraisal)\b/.test(s)) return '11080';
  if (/\bland\s+use\s+(permit|zoning)\b/.test(s)) return '12010';
  if (/\b(demo\s+permit|demolition\s+permit)\b/.test(s)) return '12020';
  if (/\bdevelopment\s+permit\b/.test(s)) return '12030';
  if (/\bbuilding\s+permit\b/.test(s)) return '12050';
  if (/\b(off\s*site\s+levy|city\s+levy|city\s+levies)\b/.test(s)) return '12060';
  if (/\bdssp\s+review\b/.test(s)) return '12070';
  if (/\butility\s+disconnection/.test(s)) return '12080';
  if (s === 'surface improvements' || /\bdriveway\s+and\s+curb\s+rehab\b/.test(s)) return '12090';
  if (/\bstreet\s+lighting\b/.test(s)) return '12110';
  if (/\b(road\s+closure|parking\s+permit)\b/.test(s)) return '12120';
  if (/\b(rpr|real\s+property\s+report)\b/.test(s)) return '13030';
  if (/\bcondominium\s+plan\b/.test(s)) return '13020';
  if (/\b(survey|stake\s*out|pinning|elevation\s+check)\b/.test(s)) return '13010';
  if (/\b(insurance|coc\b|general\s+liability)\b/.test(s)) return '14010';
  if (/\b(new\s+home\s+warranty|rental\s+use\s+designation|rental\s+designation)\b/.test(s)) return '14020';

  if (/\b(construction\s+support|site\s+labour)\b/.test(s) && !s.includes('framing')) return '30010';
  if (/\bwinter\s+conditions\b/.test(s)) return '30020';
  if (/\bsafety\s+fencing\b/.test(s)) return '30030';
  if (/\b(rentals\s*-?\s*fence|port-?a-?potty|dumpster|waste\s*&\s*disposal)\b/.test(s)) return '30050';
  if (/\b(tools,\s*equipment|gc\s+costs|site\s+maintenance)\b/.test(s)) return '30040';
  if (/\b(administration\s+and\s+accounting|project\s+accounting)\b/.test(s)) return '30070';
  if (/\bfinal\s+unit\s+clean\b/.test(s)) return '30090';
  if (/\b(temporary\s+power|site\s+utilities|site\s+services)\b/.test(s) && !s.includes('earthwork')) return '30110';
  if (/\bmanagement\s+fee\b/.test(s)) return '30130';
  if (/\bcontingency\b/.test(s)) return '30140';

  // Construction Hard Costs (20020 - 21880)
  if (/\basbestos\s+bulk\s+test/.test(s)) return '20060';
  if (/\basbestos\s+removal\b/.test(s)) return '20070';
  if (/\btree\s+removal\b/.test(s)) return '20030';
  if (/\b(shoring|shotcrete)\b/.test(s)) return '20050';
  if (/\b(demolition|foundation\s+demo|home\s+and\s+garage\s+move)\b/.test(s)) return '20020';
  if (/\bdssp\s+material/.test(s) || /\b(catch\s+basin|storm\s+tank|hydrovex|ecobloc)\b/.test(s)) return '20150';
  if (/\b(off\s*site\s+servicing|off\s*site\s+connection)\b/.test(s)) return '20140';
  if (/\b(water\s+&\s+underground|water\s+and\s+underground|water\s+&\s+offsite|water\s+and\s+offsite|dssp\s+sewer)\b/.test(s)) return '20120';
  if (/\b(excavation|earthwork|backfill|rough\s+grading|fill\s*\/\s*compaction|trucking\s*\/\s*hauling)\b/.test(s)) return '20040';

  if (/\bretaining\s+wall/.test(s)) return '20201';
  if (/\bconcrete\s+supply\b/.test(s)) return '20203';
  if (/\b(weeping\s+tile|damp\s*proofing|moisture\s+protection)\b/.test(s)) return '20204';
  if (/\b(firewall|fire\s+wall|non-combustible)\b/.test(s)) return '20205';
  if (/\bgarage\s+slab\b/.test(s)) return '21850';
  if (/\b(parking\s+lot\s+asphalt|asphalt\s+paving)\b/.test(s)) return '21850';
  if (/\b(basement\s+slab|basement\s+floor|ground\s+slabs?)\b/.test(s)) return '20206';
  if (/\bprecast\s+steps?\b/.test(s)) return '20208';
  if (/\b(exterior\s+flatwork|sidewalk|apron|driveway|patio|walkway)\b/.test(s)) return '20207';
  if (/\b(footing|cribbing|foundation)\b/.test(s)) return '20202';

  if (/\bgarage\s+lumber\b/.test(s)) return '21810';
  if (/\b(structural\s+steel|metal\s+work|screw\s+piles)\b/.test(s)) return '20340';
  if (/\bwindow\s+wells?\b/.test(s)) return '20350';
  if (/\binterior\s+stairs?\b/.test(s)) return '20330';
  if (/\bframing\s+(labour|labor)\b/.test(s)) return '20320';
  if (/\b(framing\s+material|lumber|truss|joist)\b/.test(s)) return '20310';

  if (/\b(overhead\s+door|garage\s+overhead|\bohd\b)\b/.test(s)) return '21840';
  if (/\b(garage\s+entry|garage\s+exterior\s+door|garage\s+man\s+door)\b/.test(s)) return '21830';
  if (/\b(window\s+sealant|envelope\s+seal|window\s+prep|caulking)\b/.test(s)) return '20430';
  if (/\bexterior\s+doors?\b/.test(s) && !s.includes('window')) return '20410';
  if (/\bwindows?\b/.test(s) && !s.includes('covering') && !s.includes('shutter') && !s.includes('well') && !s.includes('casing')) {
    return s.includes('door') ? '20410' : '20420';
  }

  if (/\bgarage\s+roof\b/.test(s)) return '21820';
  if (/\bflat\s+roof\b/.test(s)) return '20520';
  if (/\b(roofing|sloped\s+roof|shingles)\b/.test(s)) return '20510';
  if (/\bdecking\b|\bexterior\s+stairs\s*&\s*deck\b/.test(s)) return '20530';
  if (/\b(rainware|downspout|gutter|eavestrough)\b/.test(s)) return '20540';
  if (/\b(soffit|fascia|parapet\s+flashing)\b/.test(s)) return '20640';
  if (/\bmasonry\b/.test(s)) return '20610';
  if (/\bstucco\b/.test(s)) return '20620';
  if (/\b(exterior\s+finishing|cladding|siding|sidding|hardie)\b/.test(s)) return '20630';
  if (/\bexterior\s+railings?\b/.test(s)) return '20650';
  if (/\bexterior\s+stairs?\b/.test(s)) return '20660';
  if (/\bprivacy\s+screen/.test(s)) return '20670';
  if (/\b(mailbox|house\s+numbers?)\b/.test(s)) return '20680';

  if (/\b(hydronic|boiler)\b/.test(s)) return '20720';
  if (/\b(landscape\s*-?\s*sprinkler|irrigation)\b/.test(s)) return '21630';
  if (/\b(sprinkler\s+system|fire\s+protection|nfpa)\b/.test(s)) return '20730';
  if (/\bfireplace/.test(s)) return '20740';
  if (/\bplumbing\s+fixtures?\b/.test(s)) return '21510';
  if (/\b(plumbing|gas\s+rough|additional\s+gas)\b/.test(s)) return '20710';

  if (/\b(enmax|atco\s+connection|power\s+transformer)\b/.test(s)) return '20820';
  if (/\bev\s+rough/.test(s)) return '20830';
  if (/\bfire\s+alarm\b/.test(s)) return '20840';
  if (/\b(light\s+fixtures?|lighting\s+fixtures?)\b/.test(s)) return '21520';
  if (/\belectrical\b/.test(s)) return '20810';

  if (/\b(air\s+conditioning|\ba\/?c\s+unit\b)\b/.test(s)) return '20902';
  if (/\b(heating\s+rough|hvac|furnace)\b/.test(s)) return '20901';

  if (/\bappliance\s+install\b/.test(s)) return '21020';
  if (/\bappliances?\b/.test(s)) return '21010';

  if (/\bspray\s+foam\b/.test(s)) return '21130';
  if (/\bfirestopping\b/.test(s)) return '21160';
  if (/\b(drywall|insulation)\b/.test(s)) return '21110';

  if (/\bspecialty\s+flooring\b/.test(s)) return '21250';
  if (/\btile\s+(labour|labor|install)\b/.test(s)) return '21220';
  if (/\b(tile\s+material|tile\s+supply)\b/.test(s)) return '21210';
  if (/\btile\s+material\s*&\s*labour\b/.test(s)) return '21210';
  if (/\b(flooring\s+labour|flooring\s+labor|flooring\s+install|stair\s+nosing|lvp\s+install)\b/.test(s)) return '21240';
  if (/\b(flooring\s+material|vinyl\s+plank|\blvp\b|hardwood|carpet)\b/.test(s)) return '21230';

  if (/\bexterior\s+paint\b/.test(s)) return '21320';
  if (/\b(interior\s+paint|paint)\b/.test(s)) return '21310';

  if (/\b(cabinets?|millwork|built-?ins?|vanities)\b/.test(s)) return '21420';
  if (/\bfinishing\s+(labour|labor)\b/.test(s) && !s.includes('material')) return '21430';
  if (/\b(lockout\s+package|door\s+hardware)\b/.test(s)) return '21560';
  if (/\b(finishing\s+material|baseboard|casing|interior\s+doors?)\b/.test(s)) return '21550';

  if (/\bcounter\s*tops?\b/.test(s)) return '21570';
  if (/\bsinks?\b/.test(s) && !s.includes('excluding')) return '21510';
  if (/\binterior\s+railings?\b/.test(s)) return '21580';
  if (/\b(interior\s+glass|shower\s+glass|mirrors?)\b/.test(s)) return '21530';
  if (/\b(window\s+coverings?|window\s+shutters?|blinds)\b/.test(s)) return '21590';
  if (/\bsignage\b/.test(s)) return '21594';
  if (/\belevator\b/.test(s)) return '21598';
  if (/\b(bike\s+locker|mobility\s+locker|bicycle\s+rack)\b/.test(s)) return '21860';
  if (/\b(trees|decorative\s+rock|sod|landscaping)\b/.test(s)) return '21610';
  if (/\b(fencing|side\s+fence)\b/.test(s)) return '21620';

  return null;
}

// Resolves which ScopeLineItem on a specific Project owns a given 5-digit Cost Code + optional row description
export function resolveTargetScopeForCostCode(
  scopes: ScopeLineItem[],
  rawCode: string,
  rowDescription: string = ''
): ScopeLineItem | undefined {
  const code = (rawCode || '').trim();
  if (!code || ZENITH_TIER1_CATEGORY_CODES.has(code) || isSoftCostOrGeneralConditionCode(code)) {
    return undefined;
  }

  const descLower = (rowDescription || '').toLowerCase();

  // Build map of primary canonical 5-digit code -> ScopeLineItem on this project
  // (Works even if scope.costCode is blank, such as Glenbrook 44!)
  const primaryCodeToScope = new Map<string, ScopeLineItem>();
  scopes.forEach((s) => {
    const direct = (s.costCode || '').trim();
    const inferred = getAccurateScopeCostCode(s.name);
    const effective = (direct && direct !== '20000' && direct !== 'unassigned') ? direct : inferred;
    if (effective && !primaryCodeToScope.has(effective)) {
      primaryCodeToScope.set(effective, s);
    }
  });

  // 1. Disambiguate shared Zenith codes using row description + primary owner priority:
  if (code === '21510') {
    const mentionsSinkOnly = /\bsinks?\b/.test(descLower) && !/excluding\s+sinks?|plumbing\s+fixtures?/.test(descLower);
    if (mentionsSinkOnly && primaryCodeToScope.has('21570')) return primaryCodeToScope.get('21570');
    if (primaryCodeToScope.has('21510')) return primaryCodeToScope.get('21510');
  }

  if (code === '21560') {
    const mentionsWireShelving = /wire\s+shelving|closet\s+shelving/.test(descLower);
    if (mentionsWireShelving && primaryCodeToScope.has('21530')) return primaryCodeToScope.get('21530');
    if (primaryCodeToScope.has('21550')) return primaryCodeToScope.get('21550');
  }

  if (code === '21240') {
    const mentionsCarpetInstall = /carpet\s+install/.test(descLower) && !/flooring\s+labour|full\s+flooring/.test(descLower);
    if (mentionsCarpetInstall && primaryCodeToScope.has('21210') && !primaryCodeToScope.has('21230')) {
      return primaryCodeToScope.get('21210');
    }
    if (primaryCodeToScope.has('21240')) return primaryCodeToScope.get('21240');
    if (primaryCodeToScope.has('21230')) return primaryCodeToScope.get('21230');
    if (primaryCodeToScope.has('21210')) return primaryCodeToScope.get('21210');
  }

  if (code === '21850') {
    const mentionsAsphalt = /asphalt|parking\s+lot|paving/.test(descLower);
    if (mentionsAsphalt && primaryCodeToScope.has('21850')) return primaryCodeToScope.get('21850');
    const nonGarageSlabScope = primaryCodeToScope.get('21850');
    if (nonGarageSlabScope && !/asphalt|parking/i.test(nonGarageSlabScope.name)) {
      return nonGarageSlabScope;
    }
    if (!mentionsAsphalt && primaryCodeToScope.has('20206')) return primaryCodeToScope.get('20206');
  }

  // 2. Direct primary scope match on this project
  if (primaryCodeToScope.has(code)) {
    return primaryCodeToScope.get(code);
  }

  // 3. Walk official Zenith 2026 Sub-Code Rollup Chain
  const chain = ZENITH_SUBCODE_ROLLUP_CHAIN[code];
  if (chain) {
    for (const parentCode of chain) {
      if (primaryCodeToScope.has(parentCode)) {
        return primaryCodeToScope.get(parentCode);
      }
    }
  }

  return undefined;
}
