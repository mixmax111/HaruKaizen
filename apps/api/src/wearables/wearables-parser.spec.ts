import { describe, it, expect } from 'vitest';
import { BiometricSource, HrvMetricType } from '@harukaizen/shared';
import {
  parseGarminCsv,
  parseTcxXml,
  parseWearableJson,
} from './wearables-parser.js';

describe('Wearables Parser (CSV / JSON / XXE-safe TCX)', () => {
  it('parses Garmin CSV with partial error reporting and deterministic SHA-256 fallback externalId', () => {
    const csv = [
      'Date,Steps,Sleep Minutes,Resting HR,HRV RMSSD,Weight kg,Active Calories',
      '2026-12-25,9200,440,53,61.5,75.4,480',
      'INVALID_DATE,1000,300,60,50,75,200',
    ].join('\n');

    const res1 = parseGarminCsv(csv);
    const res2 = parseGarminCsv(csv);
    expect(res1.errors).toHaveLength(1);
    expect(res1.records).toHaveLength(1);
    expect(res1.records[0].dateKey).toBe('2026-12-25');
    expect(res1.records[0].steps).toBe(9200);
    expect(res1.records[0].hrvType).toBe(HrvMetricType.RMSSD);
    expect(res1.records[0].weightKg).toBe(75.4);
    expect(res1.records[0].activeCaloriesKcal).toBe(480);
    expect(res1.records[0].externalId).toBe(res2.records[0].externalId);
  });

  it('parses Garmin / Open Wearables JSON with sleep wake-day attribution and SDNN tagging', () => {
    const json = JSON.stringify({
      dailies: [
        {
          summaryId: 'ow-1',
          source: 'OPEN_WEARABLES',
          sleepEndTime: '2026-12-24T23:45:00.000Z',
          sleepDurationSeconds: 27000,
          sdnn: 58.2,
          activeKilocalories: 390,
        },
        {
          bad: true,
        },
      ],
    });
    const res = parseWearableJson(json, BiometricSource.GARMIN_JSON);
    expect(res.errors).toHaveLength(1);
    expect(res.records).toHaveLength(1);
    expect(res.records[0].source).toBe(BiometricSource.OPEN_WEARABLES);
    expect(res.records[0].dateKey).toBe('2026-12-25');
    expect(res.records[0].sleepMinutes).toBe(450);
    expect(res.records[0].hrvType).toBe(HrvMetricType.SDNN);
    expect(res.records[0].activeCaloriesKcal).toBe(390);
  });

  it('parses valid TCX XML and rejects XXE DOCTYPE/ENTITY payloads', () => {
    const validTcx = `<?xml version="1.0" encoding="UTF-8"?>
      <TrainingCenterDatabase>
        <Activities>
          <Activity Sport="Running">
            <Id>2026-12-25T08:00:00Z</Id>
            <Lap StartTime="2026-12-25T08:00:00Z">
              <Calories>420</Calories>
              <AverageHeartRateBpm><Value>148</Value></AverageHeartRateBpm>
            </Lap>
          </Activity>
        </Activities>
      </TrainingCenterDatabase>`;
    const parsed = parseTcxXml(validTcx);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0].source).toBe(BiometricSource.GARMIN_TCX);
    expect(parsed.records[0].activeCaloriesKcal).toBe(420);

    const xxeDoctype = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Activity>&xxe;</Activity>`;
    expect(() => parseTcxXml(xxeDoctype)).toThrow(/XXE/i);
  });
});
