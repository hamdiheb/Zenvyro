import styles from './CheckboxGroup.module.css'

// A list of checkboxes with one title. options: [{ value, label }], values: the ones that are on.
/** @param {{ legend: string, options: { value: string, label: string }[], values: string[], onChange: (values: string[]) => void }} props */
export function CheckboxGroup({ legend, options, values, onChange }) {
  const toggle = (value) => onChange(values.includes(value) ? values.filter((item) => item !== value) : [...values, value])
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {options.map(({ value, label }) => (
        <label key={value} className={styles.option}>
          <input type="checkbox" checked={values.includes(value)} onChange={() => toggle(value)} />
          {label}
        </label>
      ))}
    </fieldset>
  )
}
