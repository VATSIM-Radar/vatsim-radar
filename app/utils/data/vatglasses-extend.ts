import type { VatsimShortenedController } from '~/types/data/vatsim';
import type { VatglassesData } from '~/utils/server/storage';

// Match regex metacharacters so dataset IDs and mapping text can be interpolated as literals.
const regexSpecialCharacters = /[.*+?^${}()|[\]\\]/g;

// Identify mapping keys consisting entirely of digits, such as a ZJX sector ID.
const numericMappingKeyRegex = /^\d+$/;

export function extendVatglassesPositions(country: VatglassesData[string], positions: Record<string, VatsimShortenedController[]>, isIgnored: (id: string, callsign: string) => boolean) {
    const extend = country.extend;
    if (!extend || (extend.type !== 'match' && extend.type !== 'override' && !extend.maps?.length)) return;

    // Take a snapshot of real controllers and positions before extending, to avoid recursive duplication.
    // A controller can match multiple positions in the same dataset but only needs to extend once.
    const realPositions = new Set<string>();
    const realControllers = new Map<string, VatsimShortenedController>();
    for (const [id, atc] of Object.entries(positions)) {
        const real = atc.filter(x => !x.duplicated);
        if (!real.length) continue;

        realPositions.add(id);
        for (const controller of real) realControllers.set(controller.callsign, controller);
    }

    const escape = (text: string) => text.replace(regexSpecialCharacters, '\\$&');
    const extendedPositions = new Set<string>();
    for (const controller of realControllers.values()) {
        const remarks = controller.text_atis?.join(' ');
        if (!remarks || controller.duplicatedBy) continue;

        // Deduplicate targets that are declared repeatedly or matched by both automatic and manual rules.
        const targets = new Set<string>();
        if (extend.type === 'match' || extend.type === 'override') {
            for (const [id, position] of Object.entries(country.positions)) {
                if (realPositions.has(id)) continue;

                // Match a case-insensitive position ID followed by a frequency with one to three decimal digits.
                // For example, ARL 130.9 and ARL 130.900 both match.
                // Require a token boundary before the ID and reject trailing word characters or extra decimal digits.
                const pairs = remarks.matchAll(new RegExp(`(?:^|[^\\w.])${ escape(id) }\\s+(1\\d{2}\\.\\d{1,3})(?!\\w|\\.\\d)`, 'gi'));
                for (const pair of pairs) {
                    // Number conversion normalizes trailing zeros; override also allows the primary frequency.
                    const frequency = Number(pair[1]);
                    if (frequency === Number(position.frequency) || (extend.type === 'override' && frequency === Number(controller.frequency))) {
                        targets.add(id);
                        break;
                    }
                }
            }
        }

        // Manual mapping rules are independent of the automatic extension type and may restrict the logon suffix.
        for (const mapping of extend.maps ?? []) {
            if (mapping.suffix && !mapping.suffix.includes(controller.callsign.split('_').at(-1) ?? '')) continue;

            for (const [text, ids] of Object.entries(mapping.map ?? {})) {
                if (!text) continue;

                // Match complete, case-sensitive phrases or IDs anywhere in the remarks.
                // For numeric IDs, also reject matches inside frequencies (e.g. 10 in 120.10 or 10.200).
                const numeric = numericMappingKeyRegex.test(text);
                if (new RegExp(`(?:^|[^\\w${ numeric ? '.' : '' }])${ escape(text) }(?!\\w${ numeric ? '|\\.\\d' : '' })`).test(remarks)) {
                    for (const id of Array.isArray(ids) ? ids : [ids]) targets.add(id);
                }
            }
        }

        // Activate only known positions from this dataset; a real controller always keeps its position.
        for (const id of targets) {
            if (!Object.prototype.hasOwnProperty.call(country.positions, id) || realPositions.has(id) || isIgnored(id, controller.callsign)) continue;

            // Replace existing virtual ownership once, then allow multiple extending controllers to share the position.
            if (!extendedPositions.has(id)) {
                positions[id] = [];
                extendedPositions.add(id);
            }
            positions[id].push(controller);
        }
    }
}
