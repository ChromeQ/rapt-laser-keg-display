// Reads the "crash details" entries from a downloaded device log
// (esp32/README.md, Device log), for pnpm device:crash.

export type CrashEntry = {
  time: string;
  details: string;
  // The build that crashed, whose ELF turns the addresses into code.
  firmwareId?: string;
  // Where it crashed, then the calls that led there.
  addresses: string[];
};

// A CSV file's rows. A quoted field can hold commas, newlines and "" for a quote.
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index++) {
    const character = text[index];

    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (character !== '\r') {
      field += character;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

// The log's columns: time, uptime_s, event, details.
export const crashEntriesIn = (log: string): CrashEntry[] =>
  parseCsv(log)
    .filter(([, , event]) => event === 'crash details')
    .map(([time = '', , , details = '']) => ({
      time,
      details,
      firmwareId: /\bfirmware ([0-9a-f]{8})\b/.exec(details)?.[1],
      addresses: details.split('backtrace')[1]?.match(/0x[0-9a-f]{8}/g) ?? [],
    }));
