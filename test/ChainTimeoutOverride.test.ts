import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { deployBridgeFixture } from "./fixtures";

describe("Per-chain batch timeout override", function () {
  let admin: any;
  let bridge: any;
  let claims: any;
  let owner: any;
  let validators: any;
  let chain1: any;
  let chain2: any;
  let validatorClaimsBRC: any;
  let validatorClaimsBEC: any;
  let validatorClaimsBEFC: any;
  let signedBatch: any;
  let validatorAddressChainData: any;
  let globalTimeout: bigint;

  // chain2 is the destination chain of the fixture claims and signed batch
  const OVERRIDE = 3;

  beforeEach(async function () {
    const fixture = await loadFixture(deployBridgeFixture);

    admin = fixture.admin;
    bridge = fixture.bridge;
    claims = fixture.claims;
    owner = fixture.owner;
    validators = fixture.validators;
    chain1 = fixture.chain1;
    chain2 = fixture.chain2;
    validatorClaimsBRC = fixture.validatorClaimsBRC;
    validatorClaimsBEC = fixture.validatorClaimsBEC;
    validatorClaimsBEFC = fixture.validatorClaimsBEFC;
    signedBatch = fixture.signedBatch;
    validatorAddressChainData = fixture.validatorAddressChainData;
    globalTimeout = await claims.timeoutBlocksNumber();
  });

  async function registerChains() {
    await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
    await bridge.connect(owner).registerChain(chain2, 100, 100, validatorAddressChainData);
  }

  async function submitToQuorum(claimsToSubmit: any) {
    for (let i = 0; i < 4; i++) {
      await bridge.connect(validators[i]).submitClaims(claimsToSubmit);
    }
  }

  async function submitSignedBatchToQuorum() {
    for (let i = 0; i < 4; i++) {
      await bridge.connect(validators[i]).submitSignedBatch(signedBatch);
    }
  }

  async function mineUntilBlock(target: bigint) {
    while (BigInt(await ethers.provider.getBlockNumber()) < target) {
      await ethers.provider.send("evm_mine");
    }
  }

  describe("Admin setter", function () {
    it("Should default to no override and use the global value", async function () {
      expect(await claims.chainTimeoutBlocksNumber(chain2.id)).to.equal(0);
      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(globalTimeout);
    });

    it("Should revert if not called by owner", async function () {
      await expect(
        admin.connect(validators[0]).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE)
      ).to.be.revertedWith("Ownable: caller is not the owner");
    });

    it("Should revert if Claims is called directly instead of through Admin", async function () {
      await expect(
        claims.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE)
      ).to.be.revertedWithCustomError(claims, "NotAdminContract");
    });

    it("Should set the override for that chain only", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);

      expect(await claims.chainTimeoutBlocksNumber(chain2.id)).to.equal(OVERRIDE);
      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(OVERRIDE);
      expect(await claims.chainTimeoutBlocksNumber(chain1.id)).to.equal(0);
      expect(await claims.getTimeoutBlocksNumber(chain1.id)).to.equal(globalTimeout);
      expect(await claims.timeoutBlocksNumber()).to.equal(globalTimeout);
    });

    it("Should accept values above 255 (about one hour of 2s blocks)", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, 1800);

      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(1800);
    });

    it("Should clear the override when set to 0 and fall back to global", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, 0);

      expect(await claims.chainTimeoutBlocksNumber(chain2.id)).to.equal(0);
      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(globalTimeout);
    });

    it("Should follow later changes of the global value when no override is set", async function () {
      await admin.connect(owner).updateTimeoutBlocksNumber(7);

      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(7);

      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await admin.connect(owner).updateTimeoutBlocksNumber(9);

      expect(await claims.getTimeoutBlocksNumber(chain2.id)).to.equal(OVERRIDE);
    });

    it("Should emit UpdatedChainTimeoutBlocksNumber event", async function () {
      await expect(admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE))
        .to.emit(admin, "UpdatedChainTimeoutBlocksNumber")
        .withArgs(chain2.id, OVERRIDE);
    });
  });

  describe("Claims: chain registration", function () {
    it("Should use the global value when no override is set (unchanged behaviour)", async function () {
      await registerChains();

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      // chain2 was registered in the last block
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });

    // override set before registerChain is picked up at registration
    it("Should use the override for the overridden chain only", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);

      await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
      const block1 = BigInt(await ethers.provider.getBlockNumber());
      await bridge.connect(owner).registerChain(chain2, 100, 100, validatorAddressChainData);
      const block2 = BigInt(await ethers.provider.getBlockNumber());

      expect(await claims.nextTimeoutBlock(chain1.id)).to.equal(block1 + globalTimeout);
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(block2 + BigInt(OVERRIDE));
    });

    it("Should create a batch after the override elapsed, but not before", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await registerChains();
      await submitToQuorum(validatorClaimsBRC);

      const timeoutBlock = await claims.nextTimeoutBlock(chain2.id);
      expect(timeoutBlock).to.be.lessThan(BigInt(await ethers.provider.getBlockNumber()) + globalTimeout);

      await mineUntilBlock(timeoutBlock - 2n);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.false;

      await mineUntilBlock(timeoutBlock);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.true;
    });

    it("Should not create a batch before the global timeout when there is no override", async function () {
      await registerChains();
      await submitToQuorum(validatorClaimsBRC);

      const timeoutBlock = await claims.nextTimeoutBlock(chain2.id);

      await mineUntilBlock(timeoutBlock - 2n);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.false;

      await mineUntilBlock(timeoutBlock);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.true;
    });

    it("Should fall back to the global value after the override is cleared", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, 0);

      await registerChains();

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });
  });

  describe("Claims: re-arm of an expired empty timeout", function () {
    // redistribution calls _updateNextTimeoutBlockIfNeeded with no batch in progress and no confirmed txs
    async function expireAndRearm() {
      await registerChains();
      await mineUntilBlock(await claims.nextTimeoutBlock(chain2.id));
      await admin.connect(owner).redistributeBridgingAddrsTokens(chain2.id);
      return BigInt(await ethers.provider.getBlockNumber());
    }

    it("Should re-arm with the override", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await registerChains();
      await mineUntilBlock(await claims.nextTimeoutBlock(chain2.id));
      await admin.connect(owner).redistributeBridgingAddrsTokens(chain2.id);

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + BigInt(OVERRIDE));
    });

    it("Should re-arm with the global value when there is no override", async function () {
      const blockNumber = await expireAndRearm();

      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });
  });

  describe("Changing the override while a timeout is armed", function () {
    it("Should keep the armed timeout and apply the new value at the next re-arm", async function () {
      await registerChains();
      const armed = await claims.nextTimeoutBlock(chain2.id);

      await mineUntilBlock(armed - 6n);
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);

      // armed timeout is untouched
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(armed);

      // a pending transaction makes shouldCreateBatch depend on the timeout only
      await submitToQuorum(validatorClaimsBRC);
      await mineUntilBlock(armed - 2n);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.false;
      await mineUntilBlock(armed);
      expect(await bridge.shouldCreateBatch(chain2.id)).to.be.true;

      // next re-arm uses the new value
      await submitSignedBatchToQuorum();
      await submitToQuorum(validatorClaimsBEC);
      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + BigInt(OVERRIDE));
    });
  });

  describe("ClaimsProcessor: next timeout after a processed batch", function () {
    async function prepareBatchInProgress() {
      await registerChains();
      await submitToQuorum(validatorClaimsBRC);

      await mineUntilBlock((await claims.nextTimeoutBlock(chain2.id)) - 1n);
      await submitSignedBatchToQuorum();
    }

    it("Should use the global value after BatchExecutedClaim when no override is set", async function () {
      await prepareBatchInProgress();
      await submitToQuorum(validatorClaimsBEC);

      // the last submitted claim reached quorum in the latest block
      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });

    it("Should use the override after BatchExecutedClaim", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await prepareBatchInProgress();
      await submitToQuorum(validatorClaimsBEC);

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + BigInt(OVERRIDE));
    });

    it("Should use the global value after BatchExecutionFailedClaim when no override is set", async function () {
      await prepareBatchInProgress();
      await submitToQuorum(validatorClaimsBEFC);

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });

    it("Should use the override after BatchExecutionFailedClaim", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await prepareBatchInProgress();
      await submitToQuorum(validatorClaimsBEFC);

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + BigInt(OVERRIDE));
    });

    it("Should use the global value after the override is cleared", async function () {
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, OVERRIDE);
      await prepareBatchInProgress();
      await admin.connect(owner).updateChainTimeoutBlocksNumber(chain2.id, 0);
      await submitToQuorum(validatorClaimsBEC);

      const blockNumber = BigInt(await ethers.provider.getBlockNumber());
      expect(await claims.nextTimeoutBlock(chain2.id)).to.equal(blockNumber + globalTimeout);
    });
  });
});
