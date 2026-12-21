export interface OzBaysFlight extends OzBaysFlightInfo {
    type: string;
    distance: number;
    eibt: string;
    assigned_bay: OzBaysNamedBay | null;
}

export interface OzBaysBay extends OzBaysBayLocation {
    status: OzBaysBayStatus;
    callsign: string | null;
    arrival: {
        callsign: string;
        aircraft: string;
        departure: string;
        eibt: string;
    } | null;
}

export interface OzBaysAirport {
    icao: string;
    name: string;
    status: 'active' | 'testing';
    lat: number;
    lon: number;
}

export interface OzBaysAirportExtended extends OzBaysAirport {
    stands: OzBaysStand[];
}

export type OzBaysBayRequest = {
    flight: OzBaysFlightInfo & { airport_name: string };
    max: number;
} & ({
    available: false;
} | {
    available: true;
    locked: boolean;
    lock_reason: string | null;
    assigned_bay: OzBaysNamedBay | null;
    requests: (OzBaysBayOption & { position: number; navigraph: string | null })[];
    last_change: {
        source: 'radar';
        source_label: string;
        at: string;
    };
    options: (OzBaysBayOption & { navigraph: string })[];
});

export interface OzBaysFlightInfo {
    callsign: string;
    cid: number;
    departure: string;
    arrival: string;
    aircraft: string;
    status: string;
}

export interface OzBaysBayLocation {
    bay: string;
    navigraph: string | null;
    lat: number;
    lon: number;
}

export interface OzBaysNamedBay extends OzBaysBayLocation {
    name: string;
}

export interface OzBaysStandInfo extends OzBaysNamedBay {
    terminal: string;
    max_size: string;
    operators: string[];
    pax_type: 'DOM' | 'FRT' | 'INTL' | string | null;
}

export interface OzBaysStand extends OzBaysStandInfo {
    aircraft: string[];
}

export interface OzBaysBayOption extends OzBaysStandInfo {
    recommended: boolean;
    group: 'own' | 'open' | 'shared' | 'other';
    status: OzBaysBayStatus | 'assigned';
    status_label: string;
}

export type OzBaysBayStatus = 'reserved' | 'occupied' | 'available';
