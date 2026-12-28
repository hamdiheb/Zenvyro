import { configure } from '@testing-library/react'

// Pages load their code when they open. On a busy machine that takes longer than the default of one second.
configure({ asyncUtilTimeout: 4000 })
