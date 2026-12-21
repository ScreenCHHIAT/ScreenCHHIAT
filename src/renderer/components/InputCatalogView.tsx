import React, { useMemo, useState } from 'react';
import { INPUT_CATALOG, INPUT_CATEGORIES } from '../../shared/inputs';

export const InputCatalogView: React.FC = () => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INPUT_CATALOG.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.hex.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.vendorHint ?? '').toLowerCase().includes(q)
      );
    });
  }, [query, categoryFilter]);

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>BetterDisplay-Style MCCS Input Catalog</div>
          <div className="row-sub">
            Standard VCP <code>0x60</code> codes plus vendor-specific USB-C, Thunderbolt, and 16-bit codes.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ width: 220, maxWidth: '100%' }}
            placeholder="Search HDMI, LG, 0xD0…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="select"
            style={{ width: 190, maxWidth: '100%' }}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {INPUT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="table-scroll">
      <table className="catalog-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Category</th>
            <th>Input Name</th>
            <th>Vendor / Compatibility Notes</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((item) => (
            <tr key={`${item.category}-${item.code}`}>
              <td>
                <span className="kbd">{item.hex}</span>
              </td>
              <td>{item.category}</td>
              <td style={{ fontWeight: 600 }}>{item.label}</td>
              <td className="row-sub">{item.vendorHint ?? item.notes ?? 'Standard MCCS VCP 0x60'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
};
