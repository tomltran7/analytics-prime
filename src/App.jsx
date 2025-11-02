import React, { useState, useRef, useEffect } from 'react';
import { Send, Database, TrendingUp, BarChart3, Activity, Bug } from 'lucide-react';
import { LineChart, Line, BarChart, Bar, ScatterChart, Scatter, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ZAxis } from 'recharts';

// API configuration
const API_BASE = '/api';

// API helper functions
const apiCall = async (endpoint, options = {}) => {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers
      },
      ...options
    });

    if (!response.ok) {
      let error;
      try {
        error = await response.json();
      } catch {
        error = { error: 'API request failed' };
      }
      throw new Error(error.error || 'API request failed');
    }

    let result;
    try {
      result = await response.json();
    } catch {
      result = {};
    }
    // Defensive: Always return an object or array, never undefined/null
    if (result === undefined || result === null) {
      console.error('apiCall: response.json() returned undefined or null:', result);
      return {};
    }
    if (typeof result !== 'object') {
      console.error('apiCall: response.json() did not return an object:', result);
      return {};
    }
    return result;
  } catch (error) {
    console.error('API Error:', error);
    throw error;
  }
};

const App = () => {
  // Debug panel open/close state
  const [debugOpen, setDebugOpen] = useState(true);
  // Chart data shape debug info
  const [debugDataShape, setDebugDataShape] = useState(null);
  // Accumulated context for API requests
  const [context, setContext] = useState({});
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Hello! I can help you analyze your data. Try asking: "How are my sales doing for the last 7 days?"' }
  ]);
  // Debug panel state
  const [lastRequest, setLastRequest] = useState(null);
  const [lastResponse, setLastResponse] = useState(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentViz, setCurrentViz] = useState(null);
  const [generatedCode, setGeneratedCode] = useState('');
  const [dbConnections, setDbConnections] = useState([]);
  const [selectedDb, setSelectedDb] = useState('');
  const [hiddenSeries, setHiddenSeries] = useState(new Set());
  const chatEndRef = useRef(null);

  useEffect(() => {
    fetchDbConnections();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    // Reset hidden series when visualization changes
    setHiddenSeries(new Set());
  }, [currentViz]);

  const fetchDbConnections = async () => {
    try {
      const data = await apiCall('/databases');
      setDbConnections(data);
      if (Array.isArray(data) && data.length > 0 && data.at(0)?.id) {
        setSelectedDb(data.at(0).id);
      }
    } catch (error) {
      console.error('Failed to fetch DB connections:', error);
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: 'Failed to load database connections. Please check your backend server.'
      }]);
    }
  };

  const handleSend = async () => {
    if (!input.trim()) return;

    const userMessage = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      // Always pass a non-null context object
      const requestPayload = {
        messages: [...messages, userMessage],
        databaseId: selectedDb,
        context: context && Object.keys(context).length > 0 ? context : { info: 'No prior context' }
      };
      setLastRequest(requestPayload);
      // Call actual backend API
      const response = await apiCall('/chat', {
        method: 'POST',
        body: JSON.stringify(requestPayload)
      });
      setLastResponse(response);

      if (!response.success) {
        throw new Error(response.error || 'Chat request failed');
      }

      const aiResponse = response.response;
      // Add AI message
      const assistantMessage = { 
        role: 'assistant', 
        content: aiResponse.message || 'I processed your request.' 
      };
      setMessages(prev => [...prev, assistantMessage]);

      // If there's a query, execute it
      if (aiResponse.query) {
        try {
          const queryResult = await apiCall('/query', {
            method: 'POST',
            body: JSON.stringify({
              databaseId: selectedDb,
              query: aiResponse.query
            })
          });

          if (queryResult.success && queryResult.data) {
            // Generate visualization from actual data
            const vizData = await generateVisualization(queryResult.data, aiResponse);
            setCurrentViz(vizData);
            // Update context with latest visualization and query
            setContext(prev => ({
              ...prev,
              lastQuery: aiResponse.query,
              lastVisualization: vizData,
              lastMessage: aiResponse.message
            }));
          }

          // Set the generated SQL code
          setGeneratedCode(aiResponse.query);
        } catch (queryError) {
          console.error('Query execution error:', queryError);
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: `I generated a query but encountered an error: ${queryError.message}`
          }]);
        }
      } else if (aiResponse.visualization) {
        // Use AI-suggested visualization
        setCurrentViz(aiResponse.visualization);
        setContext(prev => ({
          ...prev,
          lastVisualization: aiResponse.visualization,
          lastMessage: aiResponse.message
        }));
        if (aiResponse.query) {
          setGeneratedCode(aiResponse.query);
          setContext(prev => ({
            ...prev,
            lastQuery: aiResponse.query
          }));
        }
      }

    } catch (error) {
      console.error('Chat error:', error);
      setLastResponse({ error: error.message });
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: `Sorry, I encountered an error: ${error.message}` 
      }]);
    } finally {
      setLoading(false);
    }
  };

  const generateVisualization = async (data, aiResponse) => {
    if (!Array.isArray(data) || data.length === 0 || typeof data.at(0) !== 'object' || data.at(0) == null) {
      console.error('generateVisualization: data is not a valid non-empty array of objects:', data);
      setDebugDataShape({
        valid: false,
        reason: 'Data is not a valid non-empty array of objects',
        data: data
      });
      if (data === undefined) {
        console.error('generateVisualization: data is undefined. Check the API response and apiCall logic.');
      }
      return null;
    } else {
      // Log shape and keys of first row
      setDebugDataShape({
        valid: true,
        keys: Object.keys(data[0]),
        length: data.length,
        sample: data.slice(0, 3)
      });
    }
    const preferredType = aiResponse?.visualization || aiResponse?.chartType || aiResponse?.generatedSQL?.chartType;
    const colors = [
      '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', 
      '#3b82f6', '#ec4899', '#14b8a6', '#f97316',
      '#8b5cf6', '#a855f7', '#06b6d4', '#84cc16'
    ];
    let firstRow = {};
    if (Array.isArray(data) && data.length > 0 && typeof data.at(0) === 'object' && data.at(0) != null) {
      firstRow = data.at(0);
    } else {
      console.error('generateVisualization: firstRow is undefined or not an object:', data);
    }
    let viz = null;
    // Defensive: Only call /visualize if data is valid and aiResponse.query is a non-empty string
    if (typeof aiResponse?.query === 'string' && aiResponse.query.trim().length > 0) {
      try {
        const payload = {
          data: data,
          query: aiResponse.query,
          preferredType: preferredType
        };
        console.debug('generateVisualization: calling /visualize with payload:', payload);
        const vizResponse = await apiCall('/visualize', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        if (vizResponse && vizResponse.success && vizResponse.visualization) {
          viz = vizResponse.visualization;
        }
      } catch (error) {
        console.error('Visualization generation error:', error);
      }
    } else {
      console.warn('generateVisualization: aiResponse.query is missing or invalid:', aiResponse?.query);
    }
    // Defensive: fallback to preferredType if /visualize did not return a type
    const baseViz = {
      type: viz?.type || preferredType || 'line',
      data: data,
      title: viz?.title || 'Query Results',
    };

    // Type-specific configuration
    if (viz?.type === 'scatter' || preferredType === 'scatter') {
      return {
        ...baseViz,
        xKey: viz?.xKey || Object.keys(firstRow)[0],
        yKey: viz?.yKey || Object.keys(firstRow)[1],
        zKey: viz?.zKey, // Optional third dimension for bubble size
        scatterSeries: viz?.scatterSeries || [{
          name: viz?.name || 'Data Points',
          color: colors[0],
          shape: 'circle'
        }]
      };
    } else if ((viz?.type === 'donut' || viz?.type === 'pie') || preferredType === 'donut' || preferredType === 'pie') {
      return {
        ...baseViz,
        type: 'donut',
        nameKey: viz?.nameKey || Object.keys(firstRow)[0],
        valueKey: viz?.valueKey || Object.keys(firstRow)[1],
        colors: colors
      };
    } else if (viz?.type === 'line' || preferredType === 'line') {
      return {
        ...baseViz,
        lines: viz?.yKeys ? viz.yKeys.map((key, idx) => ({
          key: key,
          color: colors[idx % colors.length],
          name: key.replaceAll('_', ' ').toUpperCase(),
          strokeWidth: 2,
          dot: { r: 4 },
          activeDot: { r: 6 }
        })) : [{ 
          key: Object.keys(firstRow)[1], 
          color: colors[0], 
          name: 'Value',
          strokeWidth: 2,
          dot: { r: 4 },
          activeDot: { r: 6 }
        }]
      };
    } else if (viz?.type === 'bar' || preferredType === 'bar') {
      return {
        ...baseViz,
        bars: viz?.yKeys ? viz.yKeys.map((key, idx) => ({
          key: key,
          color: colors[idx % colors.length],
          name: key.replaceAll('_', ' ').toUpperCase()
        })) : [{
          key: Object.keys(firstRow)[1],
          color: colors[0],
          name: 'Value'
        }]
      };
    }

    // Fallback: Intelligent chart type detection
    const keys = Object.keys(firstRow);
    const xKey = keys[0];

    // Identify numeric columns for multi-series
    const numericKeys = keys.slice(1).filter(key => {
      const value = firstRow[key];
      return typeof value === 'number' || !Number.isNaN(Number.parseFloat(value));
    });

    // Auto-detect best chart type
    const shouldUseDonut = data.length <= 10 && numericKeys.length === 1 && 
                          (xKey && (xKey.includes('category') || xKey.includes('type') || 
                           xKey.includes('name') || xKey.includes('segment')));

    const shouldUseScatter = numericKeys.length >= 2 && data.length >= 10;

    if (shouldUseDonut) {
      return {
        type: 'donut',
        data: data,
        title: 'Distribution Analysis',
        nameKey: xKey,
        valueKey: numericKeys[0],
        colors: colors
      };
    } else if (shouldUseScatter) {
      return {
        type: 'scatter',
        data: data,
        title: 'Correlation Analysis',
        xKey: numericKeys[0],
        yKey: numericKeys[1],
        zKey: numericKeys[2], // Optional
        scatterSeries: [{
          name: 'Data Points',
          color: colors[0],
          shape: 'circle'
        }]
      };
    }

    // Default fallback
    return {
      type: 'line',
      data: data,
      title: 'Query Results',
      lines: [{
        key: Object.keys(firstRow)[1],
        color: colors[0],
        name: 'Value',
        strokeWidth: 2,
        dot: { r: 4 },
        activeDot: { r: 6 }
      }]
    };
    }

  const toggleSeries = (seriesKey) => {
    setHiddenSeries(prev => {
      const newSet = new Set(prev);
      if (newSet.has(seriesKey)) {
        newSet.delete(seriesKey);
      } else {
        newSet.add(seriesKey);
      }
      return newSet;
    });
  };

  const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg">
          {label && <p className="font-semibold text-gray-800 mb-1">{label}</p>}
          {payload.map((entry, index) => (
            <p key={index} style={{ color: entry.color }} className="text-sm">
              {entry.name}: <span className="font-semibold">{typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}</span>
            </p>
          ))}
        </div>
      );
    }
    return null;
  };

  const CustomPieLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, name }) => {
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);

    if (percent < 0.05) return null; // Hide labels for small slices

    return (
      <text 
        x={x} 
        y={y} 
        fill="white" 
        textAnchor={x > cx ? 'start' : 'end'} 
        dominantBaseline="central"
        className="text-xs font-semibold"
      >
        {`${(percent * 100).toFixed(0)}%`}
      </text>
    );
  };

  const renderVisualization = () => {

    if (!currentViz) {
      // Show debug info if chart does not render
      return (
        <div className="bg-white rounded-lg p-6 shadow-sm border border-yellow-200">
          <h3 className="text-lg font-semibold text-yellow-700 mb-2">Chart not rendered</h3>
          <p className="text-sm text-yellow-600">No visualization available. Debug info:</p>
          <pre className="bg-gray-100 p-3 rounded border border-gray-200 overflow-auto text-xs whitespace-pre-wrap break-all resize-y" style={{ minHeight: '80px', maxHeight: '40vh' }}>
            {debugDataShape ? JSON.stringify(debugDataShape, null, 2) : 'No chart data received.'}
          </pre>
        </div>
      );
    }

    const { type, data, title, xKey, yKey, zKey, lines, bars, nameKey, valueKey, colors, scatterSeries } = currentViz;

    // --- Auto-detect single vs multi-series line chart logic ---
    // Helper: detect if a value is a date string
    const isDateField = (val) => {
      if (!val) return false;
      return typeof val === 'string' && !Number.isNaN(Date.parse(val));
    };
    // Helper: format ISO date string to MM/DD/YY
    const formatDateMMDDYY = (val) => {
      if (!isDateField(val)) return val;
      const d = new Date(val);
      if (d.toString() === 'Invalid Date') return val;
      return d.toLocaleDateString('en-US', { year: '2-digit', month: '2-digit', day: '2-digit' });
    };

    // Defensive: check for valid data array and keys
    if (!Array.isArray(data) || data.length === 0 || typeof data.at(0) !== 'object' || data.at(0) == null) {
      console.error('renderVisualization: data is not a valid non-empty array of objects:', data);
      return (
        <div className="bg-white rounded-lg p-6 shadow-sm border border-red-200">
          <h3 className="text-lg font-semibold text-red-700 mb-2">Visualization error</h3>
          <p className="text-sm text-red-600">No valid data available for visualization.</p>
        </div>
      );
    }

    let formattedData = data;
    let chartLines = Array.isArray(lines) ? lines : [];
    let chartBars = Array.isArray(bars) ? bars : [];
    let chartColors = Array.isArray(colors) ? colors : [
      '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', 
      '#3b82f6', '#ec4899', '#14b8a6', '#f97316',
      '#8b5cf6', '#a855f7', '#06b6d4', '#84cc16'
    ];
    let chartXAxisKey = xKey;
    let chartType = type;
    if (!Array.isArray(lines)) {
      console.error('renderVisualization: lines is not an array:', lines);
    }
    if (!Array.isArray(bars) && bars !== undefined) {
      console.error('renderVisualization: bars is not an array:', bars);
    }
    if (colors !== undefined && !Array.isArray(colors)) {
      console.error('renderVisualization: colors is not an array:', colors);
    }

    // Defensive: check keys
    let keys = [];
    if (Array.isArray(data) && data.length > 0 && typeof data.at(0) === 'object' && data.at(0) != null) {
      keys = Object.keys(data.at(0));
    } else {
      console.error('renderVisualization: keys could not be determined from data[0]:', data);
    }
    if (type === 'line') {
      if (keys.length === 2) {
        // Single-series: two keys only
        chartXAxisKey = keys.find(k => /date|day|time/i.test(k)) || keys[0];
        const valueKey = keys.find(k => k !== chartXAxisKey);
        formattedData = [];
        for (const row of data) {
          if (row[chartXAxisKey] !== undefined && typeof row[valueKey] === 'number' && !Number.isNaN(row[valueKey])) {
            formattedData.push({
              ...row,
              DATE_MMDDYY: formatDateMMDDYY(row[chartXAxisKey])
            });
          }
        }
        chartLines = [{ key: valueKey, color: chartColors[0] || '#8b5cf6', name: valueKey }];
        chartXAxisKey = 'DATE_MMDDYY';
      } else if (keys.length > 2) {
        // Multi-series: pivot data
        // Detect keys: date, block, value
        let sample = {};
        if (Array.isArray(data) && data.length > 0 && typeof data.at(0) === 'object' && data.at(0) != null) {
          sample = data.at(0);
        } else {
          console.error('renderVisualization: sample could not be determined from data[0]:', data);
        }
        const allKeys = Object.keys(sample);
        const dateKey = allKeys.find(k => /date|day/i.test(k)) || allKeys[0];
        const blockKey = allKeys.find(k => /blockname|block|category|group/i.test(k)) || allKeys[1];
        const valueKey = allKeys.includes('TOTAL_CLAIMS') ? 'TOTAL_CLAIMS' : (allKeys.find(k => /total|count|volume|claim/i.test(k) && k !== dateKey) || allKeys[2]);
        // Get all unique blocks
        const allBlocks = Array.from(new Set(data.map(row => row[blockKey])));
        // Group by formatted date
        const grouped = {};
        for (const row of data) {
          const isoDate = row[dateKey];
          const formattedDate = formatDateMMDDYY(isoDate);
          const block = row[blockKey];
          let value = row[valueKey];
          if (!grouped[formattedDate]) {
            grouped[formattedDate] = { DATE_MMDDYY: formattedDate };
            for (const b of allBlocks) {
              grouped[formattedDate][b] = null;
            }
          }
          if (value === undefined || value === null) {
            grouped[formattedDate][block] = null;
          } else if (typeof value === 'number') {
            grouped[formattedDate][block] = value;
          } else if (typeof value === 'string' && !Number.isNaN(Number(value))) {
            grouped[formattedDate][block] = Number(value);
          } else {
            grouped[formattedDate][block] = null;
          }
        }
        // Return sorted by date
        formattedData = Object.values(grouped).sort((a, b) => {
          const dA = new Date(a.DATE_MMDDYY);
          const dB = new Date(b.DATE_MMDDYY);
          return dA - dB;
        });
        // Assign a unique color for each line
  chartLines = allBlocks.map((block, idx) => ({ key: block, color: chartColors[idx % chartColors.length], name: block }));
        chartXAxisKey = 'DATE_MMDDYY';
      } else {
        // Defensive fallback: not enough keys for line chart
        return (
          <div className="bg-white rounded-lg p-6 shadow-sm border border-red-200">
            <h3 className="text-lg font-semibold text-red-700 mb-2">Visualization error</h3>
            <p className="text-sm text-red-600">Insufficient data columns for line chart.</p>
          </div>
        );
      }
    }

  // Filter visible lines/bars
  const visibleLines = chartLines.filter(line => !hiddenSeries.has(line.key));
  const visibleBars = chartBars.filter(bar => !hiddenSeries.has(bar.key));

    return (
      <div className="bg-white rounded-lg p-6 shadow-sm border border-gray-200">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
            {chartLines.length > 1 && (
              <p className="text-sm text-gray-500 mt-1">
                Showing {visibleLines.length} of {chartLines.length} series
              </p>
            )}
            {type === 'donut' && (
              <p className="text-sm text-gray-500 mt-1">
                {data.length} categories • Total: {data.reduce((sum, d) => sum + (d[valueKey] || 0), 0).toLocaleString()}
              </p>
            )}
            {type === 'scatter' && (
              <p className="text-sm text-gray-500 mt-1">
                {data.length} data points • X: {xKey.toUpperCase()} • Y: {yKey.toUpperCase()}
              </p>
            )}
          </div>
          
          {/* Series Toggle Controls */}
          {chartLines.length > 1 && (
            <div className="flex flex-wrap gap-2 max-w-md">
              {chartLines.map(line => (
                <button
                  key={line.key}
                  onClick={() => toggleSeries(line.key)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                    hiddenSeries.has(line.key)
                      ? 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                      : 'text-white hover:opacity-80'
                  }`}
                  style={{
                    backgroundColor: hiddenSeries.has(line.key) ? undefined : line.color
                  }}
                >
                  <span className="flex items-center gap-1">
                    <span className={`w-2 h-2 rounded-full ${hiddenSeries.has(line.key) ? 'bg-gray-400' : 'bg-white'}`}></span>
                    {line.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <ResponsiveContainer width="100%" height={350}>
          {chartType === 'line' ? (
            <LineChart data={formattedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis 
                dataKey={chartXAxisKey} 
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              <YAxis 
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend 
                wrapperStyle={{ paddingTop: '20px' }}
                onClick={(e) => toggleSeries(e.dataKey)}
                iconType="line"
              />
              {visibleLines.map(line => (
                <Line 
                  key={line.key}
                  type="monotone" 
                  dataKey={line.key} 
                  stroke={line.color} 
                  strokeWidth={line.strokeWidth || 2}
                  name={line.name}
                  dot={{ fill: line.color, r: line.dot?.r || 4 }}
                  activeDot={{ r: line.activeDot?.r || 6 }}
                  animationDuration={500}
                />
              ))}
            </LineChart>
          ) : type === 'bar' ? (
            <BarChart data={formattedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis 
                dataKey={xKey} 
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              <YAxis 
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend 
                wrapperStyle={{ paddingTop: '20px' }}
                onClick={(e) => toggleSeries(e.dataKey)}
              />
              {visibleBars.map(bar => (
                <Bar 
                  key={bar.key}
                  dataKey={bar.key} 
                  fill={bar.color}
                  name={bar.name}
                  animationDuration={500}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          ) : type === 'scatter' ? (
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis 
                type="number" 
                dataKey={xKey} 
                name={xKey.toUpperCase()}
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              <YAxis 
                type="number" 
                dataKey={yKey} 
                name={yKey.toUpperCase()}
                stroke="#6b7280"
                style={{ fontSize: '12px' }}
              />
              {zKey && (
                <ZAxis 
                  type="number" 
                  dataKey={zKey} 
                  range={[50, 400]} 
                  name={zKey.toUpperCase()}
                />
              )}
              <Tooltip 
                cursor={{ strokeDasharray: '3 3' }}
                content={<CustomTooltip />}
              />
              <Legend wrapperStyle={{ paddingTop: '20px' }} />
              {scatterSeries && scatterSeries.map((series, idx) => (
                <Scatter 
                  key={idx}
                  name={series.name}
                  data={formattedData} 
                  fill={series.color}
                  shape={series.shape || 'circle'}
                  animationDuration={500}
                />
              ))}
            </ScatterChart>
          ) : type === 'donut' ? (
            <PieChart>
              <Pie
                data={formattedData}
                cx="50%"
                cy="50%"
                labelLine={false}
                label={<CustomPieLabel />}
                outerRadius={120}
                innerRadius={60}
                fill="#8884d8"
                dataKey={valueKey}
                nameKey={nameKey}
                animationDuration={500}
              >
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={chartColors[index % chartColors.length]} />
                ))}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
              <Legend 
                verticalAlign="bottom" 
                height={36}
                formatter={(value, entry) => {
                  const total = data.reduce((sum, d) => sum + d[valueKey], 0);
                  const percent = ((entry.payload.value / total) * 100).toFixed(1);
                  return `${value} (${percent}%)`;
                }}
              />
            </PieChart>
          ) : null}
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      {/* Elevance API Debug Panel as right-side drawer */}
      {debugOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black bg-opacity-20 z-40 transition-opacity"
            onClick={() => setDebugOpen(false)}
            aria-label="Close Debug Panel"
            tabIndex={-1}
            style={{ cursor: 'pointer' }}
          />
          {/* Drawer */}
          <aside
            className="fixed top-0 right-0 h-full w-[420px] max-w-full bg-white border-l border-purple-200 shadow-lg z-50 flex flex-col text-xs"
            style={{ fontFamily: 'monospace' }}
            role="complementary"
            aria-label="Debug Panel"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-purple-100">
              <span className="font-bold text-purple-700">Elevance API Debug Panel</span>
              <button
                aria-label="Close Debug Panel"
                onClick={() => setDebugOpen(false)}
                className="p-1 rounded-full hover:bg-purple-50"
                title="Close Debug Panel"
              >
                <Bug className="w-5 h-5 text-purple-600" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-4">
              <div className="flex flex-col">
                <div className="font-semibold text-gray-600 mb-2 text-base">Last Request</div>
                <pre
                  className="bg-gray-100 p-3 rounded border border-gray-200 overflow-auto text-xs whitespace-pre-wrap break-all resize-y"
                  style={{ minHeight: '120px', maxHeight: '60vh' }}
                  tabIndex={0}
                >
                  {lastRequest ? JSON.stringify(lastRequest, null, 2) : <span className="text-gray-400">No request sent yet</span>}
                </pre>
              </div>
              <div className="flex flex-col mt-2">
                <div className="font-semibold text-gray-600 mb-2 text-base">Last Response</div>
                <pre
                  className="bg-gray-100 p-3 rounded border border-gray-200 overflow-auto text-xs whitespace-pre-wrap break-all resize-y"
                  style={{ minHeight: '180px', maxHeight: '70vh' }}
                  tabIndex={0}
                >
                  {lastResponse ? JSON.stringify(lastResponse, null, 2) : <span className="text-gray-400">No response yet</span>}
                </pre>
              </div>
            </div>
          </aside>
        </>
      )}

      {/* Always-on yellow debug panel in visualization area for diagnostics */}
      <div className="fixed bottom-4 right-4 z-[100] w-[420px] max-w-full bg-yellow-100 border border-yellow-400 rounded-lg shadow-lg p-4 text-xs" style={{ fontFamily: 'monospace' }}>
        <div className="font-bold text-yellow-800 mb-2">Chart Data Debug Panel (Always Visible)</div>
        <div className="mb-2">
          <span className="font-semibold text-yellow-700">debugDataShape:</span>
          <pre className="bg-yellow-50 p-2 rounded border border-yellow-200 overflow-auto whitespace-pre-wrap break-all resize-y" style={{ minHeight: '40px', maxHeight: '20vh' }}>{debugDataShape ? JSON.stringify(debugDataShape, null, 2) : 'No chart data received.'}</pre>
        </div>
        <div className="mb-2">
          <span className="font-semibold text-yellow-700">lastRequest:</span>
          <pre className="bg-yellow-50 p-2 rounded border border-yellow-200 overflow-auto whitespace-pre-wrap break-all resize-y" style={{ minHeight: '40px', maxHeight: '20vh' }}>{lastRequest ? JSON.stringify(lastRequest, null, 2) : 'No request sent yet.'}</pre>
        </div>
        <div>
          <span className="font-semibold text-yellow-700">lastResponse:</span>
          <pre className="bg-yellow-50 p-2 rounded border border-yellow-200 overflow-auto whitespace-pre-wrap break-all resize-y" style={{ minHeight: '40px', maxHeight: '20vh' }}>{lastResponse ? JSON.stringify(lastResponse, null, 2) : 'No response yet.'}</pre>
        </div>
      </div>
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="w-8 h-8 text-purple-600" />
            <h1 className="text-xl font-bold text-gray-800">Data Analytics AI</h1>
          </div>
          <div className="flex items-center gap-4">
            <select 
              value={selectedDb}
              onChange={(e) => setSelectedDb(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            >
              {dbConnections.map(db => (
                <option key={db.id} value={db.id}>
                  {db.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 text-sm">
              <div className="w-2 h-2 bg-green-500 rounded-full"></div>
              <span className="text-gray-600">Connected</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Chat */}
        <div className="w-96 bg-white border-r border-gray-200 flex flex-col">
          <div className="p-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-purple-600" />
              Chat Assistant
              <button
                aria-label={debugOpen ? 'Hide Debug Panel' : 'Show Debug Panel'}
                onClick={() => setDebugOpen((open) => !open)}
                className={`ml-2 p-1 rounded-full border border-transparent hover:border-purple-300 transition-colors ${debugOpen ? 'bg-purple-100' : 'bg-gray-100'}`}
                title={debugOpen ? 'Hide Debug Panel' : 'Show Debug Panel'}
              >
                <Bug className={`w-5 h-5 ${debugOpen ? 'text-purple-600' : 'text-gray-400'}`} />
              </button>
            </h2>
          </div>
          
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-lg px-4 py-2 ${
                  msg.role === 'user' 
                    ? 'bg-purple-600 text-white' 
                    : 'bg-gray-100 text-gray-800'
                }`}>
                  <p className="text-sm">{msg.content}</p>
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-100 rounded-lg px-4 py-2">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="p-4 border-t border-gray-200">
            <div className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Ask about your data..."
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
              <button
                onClick={handleSend}
                disabled={loading || !input.trim()}
                className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Panel - Visualization & Code */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Visualization Area */}
          <div className="flex-1 p-6 overflow-y-auto">
            {currentViz ? (
              renderVisualization()
            ) : (
              <div className="h-full flex items-center justify-center">
                <div className="text-center text-gray-400">
                  <BarChart3 className="w-16 h-16 mx-auto mb-4 opacity-50" />
                  <p className="text-lg">Ask a question to see visualizations</p>
                </div>
              </div>
            )}
          </div>

          {/* Code Panel */}
          <div className="h-64 border-t border-gray-200 bg-gray-900 p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
                <Database className="w-4 h-4" />
                Generated SQL Query
              </h3>
            </div>
            {generatedCode ? (
              <pre className="text-sm text-green-400 font-mono">
                <code>{generatedCode}</code>
              </pre>
            ) : (
              <div className="text-gray-400 text-sm">No query generated yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;