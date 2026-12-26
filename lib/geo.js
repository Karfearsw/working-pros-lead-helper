/* All-New-England geo + routing (Dec 26, 2026: Benji "ALL of new england",
   Gabriel "All of New England now"). Six launch states, no RI/MA fence.
   #hs-hot-leads covers all six. Pure module: browser + node tests.
   Town detection is a heuristic: explicit "Town, ST" or a state name in the
   text always beats the town table; ambiguous town names (Bristol, Salem,
   Manchester, Springfield, Newport...) resolve to the first state in
   NE_STATES order that lists them. Confidence stays with the operator. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const NE_STATES = ['RI', 'MA', 'CT', 'NH', 'ME', 'VT'];
  const STATE_NAMES = { RI: 'Rhode Island', MA: 'Massachusetts', CT: 'Connecticut', NH: 'New Hampshire', ME: 'Maine', VT: 'Vermont' };
  const TOWNS = {
    RI: ['Providence','Warwick','Cranston','Pawtucket','East Providence','Woonsocket','Newport','Central Falls','Westerly','North Kingstown','South Kingstown','Narragansett','Bristol','Barrington','East Greenwich','Smithfield','Cumberland','Lincoln','Johnston','North Providence','Coventry','West Warwick','Middletown','Portsmouth','Tiverton','Jamestown','North Smithfield','Scituate','Foster','Glocester','Burrillville','Charlestown','Richmond','Hopkinton','Exeter','West Greenwich','East Bay','Aquidneck Island'],
    MA: ['Boston','Worcester','Springfield','Cambridge','Lowell','Brockton','New Bedford','Quincy','Lynn','Fall River','Newton','Somerville','Lawrence','Waltham','Malden','Medford','Taunton','Chicopee','Weymouth','Revere','Peabody','Methuen','Barnstable','Pittsfield','Attleboro','Everett','Salem','Westfield','Leominster','Fitchburg','Haverhill','Marlborough','Woburn','Amherst','Braintree','Natick','Watertown','Roslindale','Winthrop','Falmouth','Dennis','Swampscott','Foxborough','Rochdale','Cape Cod','Mansfield','East Boston','Roxbury','Dorchester','Jamaica Plain','Brookline','Arlington','Belmont','Lexington','Concord','Framingham','Needham','Dedham','Milton','Canton','Stoughton','Randolph','Plymouth','Hyannis','Northampton','Holyoke','Greenfield','North Adams','Great Barrington','Provincetown','Chatham','Harwich','Yarmouth','Sandwich','Bourne','Wareham','Fairhaven','Dartmouth','Westport','Somerset','Swansea','Seekonk','Rehoboth','Bridgewater','Raynham','Norton','Easton','Sharon','Walpole','Norwood','Franklin','Milford','Hopkinton','Ashland','Westborough','Shrewsbury','Grafton','Auburn','Oxford','Webster','Southbridge','Sturbridge','Palmer','Belchertown','Ludlow','Agawam','Easthampton'],
    CT: ['Bridgeport','New Haven','Hartford','Stamford','Waterbury','Norwalk','Danbury','New Britain','West Hartford','Greenwich','Fairfield','Hamden','Meriden','Manchester','West Haven','Milford','Stratford','East Hartford','Shelton','Norwich','Torrington','Trumbull','Glastonbury','Enfield','Southington','Wallingford','Groton','New London','Vernon','Newington','Naugatuck','Cheshire','Windsor','Farmington','Avon','Simsbury','Granby','Suffield','South Windsor','Bloomfield','Wethersfield','Rocky Hill','Cromwell','Berlin','Plainville','Litchfield','New Milford','Brookfield','Bethel','Ridgefield','Wilton','Newtown','Monroe','Seymour','Ansonia','Derby','Orange','Woodbridge','Wolcott','Southbury','Mystic','Stonington','Old Saybrook','Essex','Madison','Guilford','Branford','East Haven','North Haven','Clinton','Westbrook','Old Lyme','East Lyme','Waterford','Montville','Colchester','Lebanon','Windham','Willimantic','Mansfield','Coventry','Bolton','Andover','Hebron','Marlborough','East Hampton','Portland','East Haddam','Haddam','Durham','Middlefield','Killingworth','Deep River','Chester','Lyme'],
    NH: ['Manchester','Nashua','Concord','Dover','Rochester','Merrimack','Hudson','Londonderry','Keene','Portsmouth','Goffstown','Laconia','Hampton','Exeter','Durham','Bedford','Hooksett','Amherst','Windham','Pelham','Litchfield','Hollis','New Boston','Weare','Henniker','Hopkinton','Bow','Pembroke','Epsom','Loudon','Franklin','Tilton','Meredith','Moultonborough','Ossipee','Wolfeboro','Wakefield','Farmington','Alton','Gilford','Belmont','Barrington','Lee','Newmarket','Stratham','Greenland','Rye','Lebanon','Hanover','Enfield','Canaan','Bristol','Plymouth','Lincoln','North Conway','Conway','Jackson','Bartlett','Gorham','Berlin','Littleton','Lancaster','Colebrook','Pittsburg','Claremont','Newport','Sunapee','New London','Warner','Bradford','Peterborough','Jaffrey','Rindge','Swanzey','Winchester','Hinsdale','Walpole','Charlestown','Springfield','Newbury','Grantham','Plainfield','Cornish','Unity','Lempster','Washington','Hillsborough','Antrim','Bennington','Greenfield','Francestown','Deering','Weare','Goffstown','New Boston','Mont Vernon','Milford','Wilton','Lyndeborough','Temple','New Ipswich','Mason','Brookline','Hollis','Amherst','Bedford','Merrimack','Litchfield','Hudson','Pelham','Windham','Salem','Atkinson','Plaistow','Hampstead','Sandown','Danville','Kingston','East Kingston','Kensington','Exeter','Brentwood','Fremont','Epping','Raymond','Candia','Auburn','Chester','Derry','Londonderry','Manchester','Hooksett','Bow','Concord'],
    ME: ['Portland','Lewiston','Bangor','South Portland','Auburn','Biddeford','Sanford','Brunswick','Saco','Augusta','Westbrook','Waterville','Presque Isle','Bath','Brewer','Caribou','Ellsworth','Old Town','Gardiner','Rockland','Belfast','Calais','Eastport','Hallowell','Camden','Rockport','Thomaston','Waldoboro','Damariscotta','Boothbay Harbor','Wiscasset','Topsham','Lisbon','Freeport','Yarmouth','Cumberland','Falmouth','Gorham','Standish','Windham','Raymond','Casco','Naples','Bridgton','Fryeburg','Brownfield','Cornish','Limerick','Shapleigh','Acton','Lebanon','Berwick','South Berwick','Eliot','Kittery','York','Ogunquit','Wells','Kennebunk','Kennebunkport','Arundel','Hollis','Buxton','Limington','Scarborough','Cape Elizabeth','Harpswell','Bowdoinham','Richmond','Boothbay','Bristol','Friendship','Cushing','Owls Head','St. George','Vinalhaven','North Haven','Islesboro','Lincolnville','Northport','Searsport','Stockton Springs','Winterport','Hampden','Hermon','Newport','Dexter','Dover-Foxcroft','Guilford','Greenville','Millinocket','East Millinocket','Lincoln','Howland','Old Town','Orono','Veazie','Bangor','Brewer','Orrington','Bucksport','Orland','Castine','Brooksville','Deer Isle','Stonington','Bar Harbor','Mount Desert','Southwest Harbor','Trenton','Lamoine','Hancock','Sullivan','Gouldsboro','Winter Harbor','Steuben','Milbridge','Cherryfield','Harrington','Columbia Falls','Jonesport','Machias','Lubec','Pembroke','Perry','Robbinston','Houlton','Presque Isle','Caribou','Fort Kent','Madawaska','Van Buren','Limestone','Mars Hill','Bridgewater','Monticello','Littleton','Hodgdon','Linneus','New Limerick','Smyrna','Oakfield','Dyer Brook','Island Falls','Patten','Sherman','Stacyville','Medway','East Millinocket','Millinocket','Millinocket'],
    VT: ['Burlington','South Burlington','Rutland','Barre','Montpelier','Winooski','St. Albans','Newport','Vergennes','Bennington','Brattleboro','Hartford','White River Junction','Middlebury','St. Johnsbury','Lyndon','Danville','Peacham','Barnet','Groton','Strafford','Sharon','Norwich','Hartland','Windsor','Weathersfield','Chester','Rockingham','Bellows Falls','Westminster','Putney','Dummerston','Guilford','Vernon','Essex','Essex Junction','Colchester','Milton','Georgia','Fairfax','Westford','Underhill','Jericho','Richmond','Hinesburg','Charlotte','Shelburne','Williston','St. George','Huntington','Bolton','Waterbury','Duxbury','Moretown','Waitsfield','Warren','Fayston','Granville','Hancock','Rochester','Bethel','Royalton','Tunbridge','Chelsea','Vershire','Corinth','Topsham','Ryegate','Newbury','Bradford','Fairlee','Thetford','Norwich','Hartford','Hartland','Windsor','Weathersfield','Springfield','Chester','Rockingham','Westminster','Putney','Dummerston','Brattleboro','Guilford','Vernon','Halifax','Whitingham','Wilmington','Dover','Wardsboro','Jamaica','Townshend','Newfane','Brookline','Athens','Grafton','Windham','Londonderry','Weston','Andover','Chester','Springfield','Weathersfield','Windsor','Hartland','Hartford','Norwich','Sharon','Strafford','Vershire','Corinth','Topsham','Groton','Ryegate','Barnet','Peacham','Danville','St. Johnsbury','Lyndon','Burke','Sutton','Sheffield','Wheelock','Glover','Greensboro','Hardwick','Woodbury','Calais','East Montpelier','Plainfield','Marshfield','Cabot','Walden','Danville','Peacham','Barnet','Ryegate','Groton','Topsham','Corinth','Vershire','Strafford','Sharon','Norwich','Hartford','Hartland','Windsor','Weathersfield','Springfield','Chester','Rockingham','Bellows Falls','Westminster','Putney','Dummerston','Brattleboro','Guilford','Vernon','Manchester','Dorset','Arlington','Shaftsbury','Bennington','Pownal'],
  };
  const TOWN_INDEX = {};
  for (const st of NE_STATES) {
    TOWNS[st] = [...new Set(TOWNS[st])];
    for (const t of TOWNS[st]) if (!(t.toLowerCase() in TOWN_INDEX)) TOWN_INDEX[t.toLowerCase()] = st;
  }
  const STATE_NAME_RE = new RegExp('\\b(' + Object.values(STATE_NAMES).join('|') + ')\\b', 'i');
  function detectTown(text) {
    const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z.\s]/g, ' ') + ' ';
    let best = null;
    for (const [town, state] of Object.entries(TOWN_INDEX)) {
      if (town.length < 4) continue;
      if (t.includes(' ' + town + ' ') && (!best || town.length > best.town.length)) {
        best = { town: town.replace(/\b\w/g, (c) => c.toUpperCase()), state };
      }
    }
    return best;
  }
  function detectState(text) {
    const t = String(text || '');
    const nameHit = t.match(STATE_NAME_RE);
    if (nameHit) return Object.keys(STATE_NAMES).find((k) => STATE_NAMES[k].toLowerCase() === nameHit[1].toLowerCase());
    const comma = t.match(/,\s*(RI|MA|CT|NH|ME|VT)\b/);
    if (comma) return comma[1];
    // "Manchester NH" (capitalized town + uppercase abbrev) beats town table;
    // all-caps "HELP ME" does not match, so the pronoun can't fake Maine.
    const townAbbrev = t.match(/[A-Z][a-z]+(?:\s[A-Z][a-z]+)?\s+(RI|MA|CT|NH|ME|VT)\b/);
    if (townAbbrev) return townAbbrev[1];
    const town = detectTown(t);
    return town ? town.state : null;
  }
  // Group/page context: the extension knows which group it is standing
  // in, so a post that never names its town still has a location.
  // Parses FB group slugs/names ("WalthamResidents", "eastbayri",
  // "somerville.ma.community", "swampscottnest", "Waltham, MA
  // Residents") against the town table. Returns
  // {town, state, locationConfidence, source:'group'} or null.
  // Town+state = 8 (strong, not certain — posters can be from the next
  // town over); state-only = 5. In-text town still beats group context.
  // Known target-group slugs whose town is not in the slug itself.
  const GROUP_ALIASES = {
    ournk: { town: 'North Kingstown', state: 'RI' },
    davissquare: { town: 'Somerville', state: 'MA' },
    biggesttownsmalleststate: { town: null, state: 'RI' },
    middletownriresidents: { town: 'Middletown', state: 'RI' },
    quirkyroslindalemessageboard: { town: 'Roslindale', state: 'MA' },
    maldenneighborshelping: { town: 'Malden', state: 'MA' },
    watertownstrong: { town: 'Watertown', state: 'MA' },
    foxborodiscussion: { town: 'Foxborough', state: 'MA' },
  };
  function groupContext(slugOrName) {
    const raw = String(slugOrName || '').trim();
    if (!raw) return null;
    const alias = GROUP_ALIASES[raw.toLowerCase().replace(/[^a-z]/g, '')];
    if (alias) return { town: alias.town, state: alias.state, locationConfidence: alias.town ? 8 : 5, source: 'group' };
    // "Waltham, MA Residents" style names resolve via the text detectors.
    const nameTown = detectTown(raw);
    const nameState = detectState(raw);
    if (nameTown && /\s/.test(raw)) {
      return { town: nameTown.town, state: nameState || nameTown.state, locationConfidence: 8, source: 'group' };
    }
    // Slug: split camelCase, dots, underscores, hyphens; also try the
    // slug with common group suffixes stripped ("swampscottnest" ->
    // "swampscott", "WalthamResidents" -> "waltham").
    const spaced = raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ');
    const words = spaced.toLowerCase().split(/\s+/).filter(Boolean);
    const SUFFIX = ['residents', 'community', 'nest', 'neighbors', 'neighbours', 'discussion', 'forum', 'group', 'ma', 'ri', 'ct', 'nh', 'me', 'vt'];
    const candidates = [spaced.toLowerCase(), words.join(' ')];
    const stripped = words.filter((w) => !SUFFIX.includes(w)).join(' ');
    if (stripped) candidates.push(stripped);
    const squashed = raw.toLowerCase().replace(/[^a-z]/g, '');
    for (const suf of ['residents', 'community', 'nest', 'neighbors', 'discussion', 'forum']) {
      if (squashed.endsWith(suf) && squashed.length > suf.length) candidates.push(squashed.slice(0, -suf.length));
    }
    // Trailing state abbrev glued to the slug ("eastbayri" -> "east bay" + RI).
    let slugState = null;
    for (const st of NE_STATES) {
      if (words.includes(st.toLowerCase())) slugState = st;
    }
    if (!slugState && squashed.length > 4) {
      const tail = squashed.slice(-2).toUpperCase();
      if (NE_STATES.includes(tail)) {
        slugState = tail;
        candidates.push(squashed.slice(0, -2));
        // "eastbay" -> "east bay": try splitting at known town prefixes.
        const base = squashed.slice(0, -2);
        for (const town of Object.keys(TOWN_INDEX)) {
          if (town.replace(/\s/g, '') === base) candidates.push(town);
        }
      }
    }
    let best = null;
    for (const cand of candidates) {
      const hit = detectTown(' ' + cand + ' ');
      if (hit && (!best || hit.town.length > best.town.length)) best = hit;
    }
    if (best) {
      return { town: best.town, state: slugState || best.state, locationConfidence: 8, source: 'group' };
    }
    if (slugState || nameState) {
      return { town: null, state: slugState || nameState, locationConfidence: 5, source: 'group' };
    }
    return null;
  }
  function isNE(state) { return NE_STATES.includes(state); }
  function stateChannel(state) { return isNE(state) ? '#' + state.toLowerCase() + '-leads' : '#nationwide-leads'; }
  // Routing contract: every lead -> #v2-intake; NE lead -> its state channel;
  // hot NE lead -> #hs-hot-leads (all six states since Dec 26, 2026).
  function channelsFor(record) {
    const out = ['#v2-intake'];
    if (isNE(record && record.state)) {
      out.push(stateChannel(record.state));
      if (record.tier === 'hot') out.push('#hs-hot-leads');
    } else if (record && record.state) out.push('#nationwide-leads');
    return out;
  }
  return { geo: { NE_STATES, STATE_NAMES, TOWNS, detectState, detectTown, groupContext, isNE, stateChannel, channelsFor } };
});
